import { Rules } from '../types.js';

export const internationalRules: Rules = Object.freeze({
  id: 'international',
  boardSize: 10,
  coordinateFormat: 'numeric',
  firstMover: 'white',
  menCaptureBackward: true,
  kingsFly: true,
  captureChoice: 'maximum',
  promotionDuringCapture: 'stay-man-if-continues',
  draw: Object.freeze({
    occurrencesForDraw: 3,
    kingMovesWithoutCaptureLimit: 25,
    endgame: Object.freeze({
      enabled: true,
      singleKingVsOneKingLimit: 5,
      singleKingVsTwoOrFewerLimit: 5,
      singleKingVsThreeLimit: 16,
      threeLimitRequiresThreeKings: false,
      capturesContinueLimit: true,
    }),
  }),
});
