# What the sandbox puts around the learner's Python. It runs inside MicroPython.
#
# Nothing here calls into the app while Python is busy. A handler is run one step
# at a time: each step ends by saying what it is waiting for, as JSON, and
# python.ts does that and starts the next step with the reply.
import io
import json
import math
import random
import sys

import simjs

_INFINITE = (float('inf'), float('-inf'))
_DEPTH = 40


class SimError(Exception):
    pass


class _Failed(Exception):
    """An error from one of the calls gather was running, already reported."""


class _Send:
    def __init__(self, to, message):
        self.to = to
        self.message = message


class _All:
    def __init__(self, calls):
        self.calls = calls


def _plain(value, depth=0):
    """A copy of value made only of what JSON can hold."""
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        return None if value != value or value in _INFINITE else value
    if depth > _DEPTH:
        raise ValueError('The data is nested too deeply, or holds itself.')
    if isinstance(value, (list, tuple)):
        # Most lists hold whole numbers, which need no looking into.
        return [item if type(item) is int else _plain(item, depth + 1) for item in value]
    items = value if isinstance(value, dict) else getattr(value, '__dict__', None)
    if items is None:
        raise TypeError('Plain data was expected, not a ' + type(value).__name__)
    return {str(key): _plain(item, depth + 1) for key, item in items.items()}


def _report(error):
    if isinstance(error, _Failed):
        return error.args[0]
    text = io.StringIO()
    sys.print_exception(error, text)
    # The last line of the learner's own that the error passed through.
    line = None
    for row in text.getvalue().split('\n'):
        row = row.strip()
        if row.startswith('File "sim-'):
            line = int(row.split(', line ')[1].split(',')[0])
    return {'type': type(error).__name__, 'message': str(error), 'line': line}


def send(to, message=None):
    reply = yield _Send(str(to), _plain(message))
    if 'error' in reply:
        raise SimError(reply['error'])
    return reply['response']


def gather(*calls):
    for call in calls:
        if type(call).__name__ != 'generator':
            raise SimError('gather takes calls, such as gather(send(...), send(...)).')
    reply = yield _All(calls)
    if 'error' in reply:
        raise _Failed(reply['error'])
    return reply['results']


# Only gather: the real asyncio waits on real time, which the simulator doesn't use.
class _Asyncio:
    pass


_asyncio = _Asyncio()
_asyncio.gather = gather
sys.modules['asyncio'] = _asyncio


class _Memory:
    def __init__(self, number):
        self._number = number

    def get(self, key, default=None):
        text = simjs.memoryGet(self._number, str(key))
        return json.loads(text) if text else default

    def set(self, key, value):
        simjs.memorySet(self._number, str(key), json.dumps(_plain(value)))

    def delete(self, key):
        simjs.memoryDelete(self._number, str(key))


# The app's own hash, which is much quicker than one written here. Numbers cross
# from JavaScript as signed 32 bits, so the sign is taken off again.
def _hash(text):
    return simjs.hash(str(text)) & 0xFFFFFFFF


def _softmax(scores):
    top = max(scores)
    odds = [math.exp(score - top) for score in scores]
    total = sum(odds)
    return [each / total for each in odds]


def _sigmoid(x):
    return 1 / (1 + math.exp(-x))


_HELPERS = {'hash': _hash, 'softmax': _softmax, 'sigmoid': _sigmoid}


def _load(name, code, entry, helpers):
    """The function called entry that the code defines, or a report of why not."""
    space = {'__name__': name}
    try:
        for helper in helpers.split():
            space[helper] = _HELPERS[helper]
        exec(compile(code, 'sim-' + name + '.py', 'exec'), space)
        found = space.get(entry)
        if not callable(found):
            raise SimError('Define a function called ' + entry + '.')
    except BaseException as error:
        return json.dumps(_report(error))
    return found


# Handlers

_tasks = {}
_started = [0]


def _begin(coroutine):
    _started[0] += 1
    _tasks[_started[0]] = coroutine
    return _started[0]


def _result(value):
    if type(value).__name__ == 'generator':
        raise SimError("A call wasn't awaited. Write await before send(...).")
    return _plain(value)


def _start(function, request, memory):
    try:
        result = function(json.loads(request), send, _Memory(memory))
        if type(result).__name__ == 'generator':
            return json.dumps({'task': _begin(result)})
        return json.dumps({'done': _result(result)})
    except BaseException as error:
        return json.dumps({'error': _report(error)})


def _step(task, reply):
    try:
        try:
            coroutine = _tasks[task]
            waiting = coroutine.send(json.loads(reply) if reply else None)
            while not isinstance(waiting, (_Send, _All)):
                # Raised inside the code, so that the line is known.
                waiting = coroutine.throw(
                    SimError('Only send(...) and asyncio.gather(...) can be awaited here.')
                )
        except StopIteration as stop:
            del _tasks[task]
            return json.dumps({'done': _result(stop.value)})
        if isinstance(waiting, _All):
            return json.dumps({'all': [_begin(call) for call in waiting.calls]})
        return json.dumps({'send': [waiting.to, waiting.message]})
    except BaseException as error:
        _tasks.pop(task, None)
        return json.dumps({'error': _report(error)})


# Labs. An answer is a letter for its kind, then the value.

_objects = []


def _answer(value):
    if value is None:
        return 'u'
    if isinstance(value, str):
        return 's' + value
    return 'j' + json.dumps(_plain(value))


def _failed(error):
    return 'e' + json.dumps(_report(error))


def _call(function, args):
    try:
        return _answer(function(*json.loads(args)))
    except BaseException as error:
        return _failed(error)


def _call_text(function, *args):
    # Text needs no JSON, which matters for a cache tried on many keys.
    try:
        return _answer(function(*args))
    except BaseException as error:
        return _failed(error)


def _create(function, args):
    try:
        _objects.append(function(*json.loads(args)))
    except BaseException as error:
        return _failed(error)
    return len(_objects) - 1


def _member(number, name):
    thing = _objects[number]
    return thing.get(name) if isinstance(thing, dict) else getattr(thing, name, None)


def _look(number, name):
    try:
        found = _member(number, name)
        return 'm' if callable(found) else _answer(found)
    except BaseException as error:
        return _failed(error)


def _method(number, name, args):
    return _call(_member(number, name), args)


def _method_text(number, name, *args):
    return _call_text(_member(number, name), *args)


def _fill(number, name, value):
    items = _member(number, name)
    for i in range(len(items)):
        items[i] = json.loads(value)
