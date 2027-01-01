// What the shop's database starts with. All of it is made up.
import type { ScenarioData } from '../../engine/logic/types.ts'

export const products = [
  { id: 1, name: 'Blue mug', price: 8 },
  { id: 2, name: 'Notebook', price: 5 },
  { id: 3, name: 'Desk lamp', price: 30 },
  { id: 4, name: 'Backpack', price: 45 },
  { id: 5, name: 'Water bottle', price: 12 },
  { id: 6, name: 'Headphones', price: 60 },
]

export const data: ScenarioData = {
  database: {
    products,
    ...Object.fromEntries(products.map((product) => [`product:${product.id}`, product])),
  },
  storage: {},
  recommendations: [],
}
