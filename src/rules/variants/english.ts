import { Rules } from '../types.js';

export const englishRules: Rules = Object.freeze({
  id: 'english',
  boardSize: 8,
  coordinateFormat: 'numeric',
  firstMover: 'black',
  menCaptureBackward: false,
  kingsFly: false,
  captureChoice: 'any',
  promotionDuringCapture: 'ends-move',
  draw: Object.freeze({
    occurrencesForDraw: 3,
    kingMovesWithoutCaptureLimit: 40,
  }),
});
