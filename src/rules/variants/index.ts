import { UnknownVariantError } from '../errors.js';
import { Rules, VariantId } from '../types.js';
import { englishRules } from './english.js';
import { internationalRules } from './international.js';
import { ukrainianRules } from './ukrainian.js';

export { englishRules, internationalRules, ukrainianRules };

export function getRulesById(id: VariantId | string): Rules {
  switch (id.trim().toLowerCase()) {
    case 'ukrainian':
      return ukrainianRules;
    case 'english':
      return englishRules;
    case 'international':
      return internationalRules;
    default:
      throw new UnknownVariantError(id);
  }
}
