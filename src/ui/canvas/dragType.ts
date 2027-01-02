/** What a component dragged from the menu of boxes carries. */
export const DRAG_TYPE = 'application/x-system-sim-component'

/** A box is carried by its type, with `:` and the kind after it where it has kinds. */
export const dragData = (type: string, kind?: string) => (kind ? `${type}:${kind}` : type)
