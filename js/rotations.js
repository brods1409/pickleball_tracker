export const FORMAT_CONFIGS = {
 "4_1game": {
  playerCount: 4,
  label: "Single Match (1 Game)",
  heading: "Match Schedule (Single Match — 4 Players)",
  equalGames: true,
  games: [
   { id: 1, teamA: [0, 1], teamB: [2, 3], sit: [] }
  ]
 },
 "4_3game": {
  playerCount: 4,
  label: "3-Game All Partners (3 each, 0 byes)",
  heading: "Match Schedule (4 Players — 3 Games)",
  equalGames: true,
  games: [
   { id: 1, teamA: [0, 1], teamB: [2, 3], sit: [] },
   { id: 2, teamA: [0, 2], teamB: [1, 3], sit: [] },
   { id: 3, teamA: [0, 3], teamB: [1, 2], sit: [] }
  ]
 },
 "5_5game": {
  playerCount: 5,
  label: "5-Game All Partners (4 each, 1 bye)",
  heading: "Match Schedule (5 Players — 5 Games)",
  equalGames: true,
  games: [
   { id: 1, teamA: [0, 1], teamB: [2, 3], sit: [4] },
   { id: 2, teamA: [0, 2], teamB: [3, 4], sit: [1] },
   { id: 3, teamA: [0, 3], teamB: [1, 4], sit: [2] },
   { id: 4, teamA: [0, 4], teamB: [1, 2], sit: [3] },
   { id: 5, teamA: [1, 3], teamB: [2, 4], sit: [0] }
  ]
 },
 "6_6game": {
  playerCount: 6,
  label: "6-Game Balanced (4 each, 2 byes)",
  heading: "Match Schedule (6 Players — 6-Game Balanced)",
  equalGames: true,
  games: [
   { id: 1, teamA: [0, 1], teamB: [2, 3], sit: [4, 5] },
   { id: 2, teamA: [0, 4], teamB: [2, 5], sit: [1, 3] },
   { id: 3, teamA: [1, 5], teamB: [3, 4], sit: [0, 2] },
   { id: 4, teamA: [0, 2], teamB: [4, 5], sit: [1, 3] },
   { id: 5, teamA: [0, 3], teamB: [1, 4], sit: [2, 5] },
   { id: 6, teamA: [1, 2], teamB: [3, 5], sit: [0, 4] }
  ]
 },
 "6_8game": {
  playerCount: 6,
  label: "8-Game Extended (15 pairs)",
  heading: "Match Schedule (6 Players — 8-Game Extended)",
  equalGames: false,
  games: [
   { id: 1, teamA: [0, 1], teamB: [2, 3], sit: [4, 5] },
   { id: 2, teamA: [0, 2], teamB: [4, 5], sit: [1, 3] },
   { id: 3, teamA: [1, 4], teamB: [3, 5], sit: [0, 2] },
   { id: 4, teamA: [0, 3], teamB: [1, 5], sit: [2, 4] },
   { id: 5, teamA: [0, 4], teamB: [2, 5], sit: [1, 3] },
   { id: 6, teamA: [1, 2], teamB: [3, 4], sit: [0, 5] },
   { id: 7, teamA: [0, 5], teamB: [1, 3], sit: [2, 4] },
   { id: 8, teamA: [2, 4], teamB: [0, 1], sit: [3, 5] }
  ]
 },
 "7_7game": {
  playerCount: 7,
  label: "7-Game Balanced (4 each, 3 byes)",
  heading: "Match Schedule (7 Players — 7 Games)",
  equalGames: true,
  games: [
   { id: 1, teamA: [0, 1], teamB: [2, 4], sit: [3, 5, 6] },
   { id: 2, teamA: [1, 2], teamB: [3, 5], sit: [0, 4, 6] },
   { id: 3, teamA: [2, 3], teamB: [4, 6], sit: [0, 1, 5] },
   { id: 4, teamA: [3, 4], teamB: [5, 0], sit: [1, 2, 6] },
   { id: 5, teamA: [4, 5], teamB: [6, 1], sit: [0, 2, 3] },
   { id: 6, teamA: [5, 6], teamB: [0, 2], sit: [1, 3, 4] },
   { id: 7, teamA: [6, 0], teamB: [1, 3], sit: [2, 4, 5] }
  ]
 },
 "8_8game": {
  playerCount: 8,
  label: "8-Game Balanced (4 each, 4 byes)",
  heading: "Match Schedule (8 Players — 8 Games)",
  equalGames: true,
  games: [
   { id: 1, teamA: [0, 1], teamB: [2, 3], sit: [4, 5, 6, 7] },
   { id: 2, teamA: [4, 5], teamB: [6, 7], sit: [0, 1, 2, 3] },
   { id: 3, teamA: [0, 2], teamB: [4, 6], sit: [1, 3, 5, 7] },
   { id: 4, teamA: [1, 3], teamB: [5, 7], sit: [0, 2, 4, 6] },
   { id: 5, teamA: [0, 4], teamB: [1, 5], sit: [2, 3, 6, 7] },
   { id: 6, teamA: [2, 6], teamB: [3, 7], sit: [0, 1, 4, 5] },
   { id: 7, teamA: [0, 7], teamB: [2, 5], sit: [1, 3, 4, 6] },
   { id: 8, teamA: [1, 6], teamB: [3, 4], sit: [0, 2, 5, 7] }
  ]
 }
};

export const DEFAULT_FORMAT_BY_COUNT = {
 4: "4_3game",
 5: "5_5game",
 6: "6_6game",
 7: "7_7game",
 8: "8_8game"
};

export function makeEmptyScores() {
 const out = {};
 Object.keys(FORMAT_CONFIGS).forEach((key) => {
  out[key] = Array(FORMAT_CONFIGS[key].games.length)
   .fill(null)
   .map(() => ({ a: 0, b: 0 }));
 });
 return out;
}
