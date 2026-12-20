export const scenes = {
 place: {
  prompt: "Where should I eat by the Brisbane River?",
  memory: "Your Taste · sashimi, citrus, riverside tables",
  reply: "I remember the ponzu you loved. Try the tuna with ponzu and lime at Yoko, then linger by the river.",
 },
 plan: {
  prompt: "Can you fit dinner and a river walk into my evening?",
  memory: "Your Taste · unhurried dinners, a walk afterwards",
  reply: "Give dinner 75 minutes before your walk under Story Bridge. Move dinner time to see when to arrive.",
 },
 photo: {
  prompt: "I loved this sashimi plate, especially the citrus dressing. Where in Brisbane could I take a friend for something like it, and what should we order?",
  memory: "Your Taste · bright dressings, fish served raw",
  reply: "For that clean bite, try Yoko’s market sashimi selection. If you want citrus too, order the tuna with ponzu and lime.",
 },
 recall: {
  prompt: "What did we want to order next time at Yoko?",
  memory: "Your Taste · last dinner, saved order for two",
  reply: "You wanted the market sashimi again. Your friend liked the citrus dressing, so add the tuna with ponzu and lime to share.",
 },
 map: {
  prompt: "Show me where to walk after dinner.",
  memory: "Your Taste · water views after a meal",
  reply: "Step out of Yoko onto the wharf and follow the river towards Story Bridge. Here’s your dinner stop on the waterfront.",
 },
} as const;
export type TasteScene = keyof typeof scenes;
