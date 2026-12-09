import { Rules } from '../types.js';

export const ukrainianRules: Rules = Object.freeze({
  id: 'ukrainian',
  boardSize: 8,
  coordinateFormat: 'algebraic',
  firstMover: 'white',
  menCaptureBackward: true,
  kingsFly: true,
  captureChoice: 'any',
  promotionDuringCapture: 'continue-as-king',
  draw: Object.freeze({
    occurrencesForDraw: 3,
    kingMovesWithoutCaptureLimit: 15,
    endgame: Object.freeze({
      enabled: true,
      singleKingVsOneKingLimit: 5,
      singleKingVsTwoOrFewerLimit: 5,
      singleKingVsThreeLimit: 15,
      threeLimitRequiresThreeKings: true,
      capturesContinueLimit: false,
    }),
  }),
});
