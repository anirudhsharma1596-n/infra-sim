// The chats the database already holds. They are long, so that sending all of one
// to the model each time is slow to pay for.

const trip: [string, string][] = [
  ['I am planning a trip to Kerala in December. What should I pack?', 'Light cotton clothes, comfortable sandals and a small umbrella are a good start.'],
  ['Is it very hot there at that time of the year?', 'December is one of the milder months, warm by day and pleasant in the evenings.'],
  ['We want to spend a night on a houseboat. Where do people do that?', 'Most houseboats leave from Alleppey, and the backwaters are calm and easy to enjoy.'],
  ['How early should we book the houseboat for the holidays?', 'A few weeks ahead is sensible, as the end of December is the busiest time.'],
  ['Can you suggest a hill station for two days after that?', 'Munnar is a good choice, with tea gardens, cool air and short walks.'],
  ['How do we get from the backwaters to the hills?', 'A hired car with a driver is the usual way, and the road takes most of a day.'],
  ['Are there good places to eat vegetarian food on the way?', 'Yes, many small places serve rice meals with several vegetable dishes.'],
  ['What is a good present to bring back for my parents?', 'Tea and spices travel well, and they are easy to find in the hill towns.'],
  ['Should we carry cash or will cards be enough?', 'Carry some cash for small shops and stalls, and use cards at hotels.'],
  ['Is there a beach we could see on the last day?', 'Varkala has cliffs above the sea and is a relaxed place to finish a trip.'],
  ['What time does it get dark there in December?', 'The sun sets a little after six, so plan drives to end before then.'],
  ['Do we need anything for mosquitoes near the water?', 'Take a repellent and wear long sleeves in the evening near the backwaters.'],
  ['How many days do you think the whole plan needs?', 'Six days is comfortable, with one of them for travel between places.'],
  ['Could you put the plan in order for me?', 'Houseboat first, then two nights in the hills, then the beach before going home.'],
  ['Is it a good idea to see a dance performance one evening?', 'Many towns hold short evening shows, which are a pleasant way to spend an hour.'],
  ['What should I remember to do before we leave?', 'Book the boat and rooms, keep copies of your tickets and check the weather.'],
  ['Will there be phone signal on the water?', 'It is patchy in places, so download your maps and bookings beforehand.'],
  ['Is the tap water safe to drink on a trip like this?', 'Drink bottled or filtered water, and ask for drinks without ice at stalls.'],
  ['What shoes are best for walking in the tea gardens?', 'Closed shoes with a good grip are best, as the paths can be wet and steep.'],
  ['Can children come on the houseboat safely?', 'Yes, many families go, but keep young children away from the open sides.'],
  ['Is there an elephant place worth a visit?', 'Choose a place that does not offer rides, and watch from a respectful distance.'],
  ['How much should we tip the driver at the end?', 'A small amount for each day is kind, given together on the last day.'],
  ['Are the roads in the hills very winding?', 'They are, so anyone who feels sick in cars should sit in the front seat.'],
  ['What local dish should we try at least once?', 'Try appam with vegetable stew for breakfast, which many places do well.'],
  ['Is it a problem to travel with a big suitcase?', 'A soft bag is easier on the boat and in small cars than a large hard case.'],
  ['Where could we watch the sunset near the coast?', 'The cliff path at Varkala is a favourite spot as the evening cools down.'],
  ['Do shops close in the afternoon?', 'Some small ones do for an hour or two, while larger shops stay open.'],
  ['Should we take a jumper for the hills?', 'Take a light one, since mornings and nights in the hills can feel cold.'],
  ['Can we visit a spice garden on the way up?', 'Yes, several along the road give short tours and sell what they grow.'],
  ['How long is the walk to the waterfall near Munnar?', 'It is short from the road, though the steps down can be slippery.'],
  ['Is it all right to take photos in the temples?', 'Ask first, as many do not allow cameras inside, and dress modestly.'],
  ['What is the best way to get to the airport at the end?', 'Book a car the day before and leave early, allowing for traffic.'],
  ['Any last advice for us?', 'Keep the days light, leave room for rest and enjoy the slow parts of it.'],
]

/** A long chat that began with a name. */
export const longChat = (name: string) => [
  { role: 'user', content: `Hello, my name is ${name}.` },
  { role: 'assistant', content: `Nice to meet you, ${name}.` },
  ...trip.flatMap(([question, answer]) => [
    { role: 'user', content: question },
    { role: 'assistant', content: answer },
  ]),
]

export const data = {
  database: { 'chat:u3': longChat('Priya') },
  storage: {},
  recommendations: [],
}
