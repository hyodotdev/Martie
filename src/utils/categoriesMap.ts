import {t} from '../STRINGS';

/**
 * Categories Localization Map
 *
 * @see /convex/schema.ts - Database schema
 * @see /convex/functions.ts - Initial data
 *
 * This map connects category names from the database with their localized strings.
 * The 'name' field must match exactly with the 'name' in the database.
 */
export interface Category {
  name: string;
  localizedString: string;
}

const CATEGORIES = [
  ['BASIC_SCIENCE', 'categoriesMap.basicScience'],
  ['DIGITAL_LITERACY', 'categoriesMap.digitalLiteracy'],
  ['ECONOMY_AND_FINANCE', 'categoriesMap.economyAndFinance'],
  ['FIRST_AID_AND_SAFETY', 'categoriesMap.firstAidAndSafety'],
  ['GENERAL_KNOWLEDGE', 'categoriesMap.generalKnowledge'],
  ['GEOGRAPHY_AND_CULTURE', 'categoriesMap.geographyAndCulture'],
  ['LAW_AND_RIGHTS', 'categoriesMap.lawAndRights'],
  ['LIFE_HACKS', 'categoriesMap.lifeHacks'],
  ['POP_CULTURE', 'categoriesMap.popCulture'],
  ['WORLD_HISTORY', 'categoriesMap.worldHistory'],
  ['HEALTH_AND_NUTRITION', 'categoriesMap.healthAndNutrition'],
  ['PSYCHOLOGY', 'categoriesMap.psychology'],
  ['ENVIRONMENT_AND_CLIMATE', 'categoriesMap.environmentAndClimate'],
  ['TECHNOLOGY_AND_AI', 'categoriesMap.technologyAndAi'],
  ['FOOD_AND_COOKING', 'categoriesMap.foodAndCooking'],
  ['SPORTS', 'categoriesMap.sports'],
  ['SPACE_AND_ASTRONOMY', 'categoriesMap.spaceAndAstronomy'],
  ['ANIMALS_AND_NATURE', 'categoriesMap.animalsAndNature'],
  ['ART_AND_MUSIC', 'categoriesMap.artAndMusic'],
  ['LANGUAGE_AND_COMMUNICATION', 'categoriesMap.languageAndCommunication'],
] as const;

export const categoriesMap: Category[] = CATEGORIES.map(([name, key]) => ({
  name,
  // Read on every use so it follows a language change.
  get localizedString() {
    return t(key);
  },
}));
