import { defaultPersonalGameConfig, type PersonalGameConfig } from "@matestable/matie-contracts/travel/personal-game";

// These values seed a new world; existing worlds keep their saved configuration.
export const gameDefaults: PersonalGameConfig = {
 ...defaultPersonalGameConfig,
 rules: { ...defaultPersonalGameConfig.rules },
};
