export interface Candidate {
  answer: string;
  weight: number;
}

export interface Clue {
  text: string;
  eliminates: string[];
}

export interface Riddle {
  id: string;
  title: string;
  prompt: string;
  candidates: Candidate[];
  correctAnswer: string;
  clues: Clue[];
  expectedGainsBps: number[];
}

export const riddles: readonly Riddle[] = [
  {
    id: "borrowed-shape",
    title: "Borrowed Shape",
    prompt: "I keep the shape of a guest that’s gone. By noon I loosen my grip. The next wave takes both of us. What am I?",
    candidates: [
      { answer: "A shadow on the shore", weight: 42 },
      { answer: "A footprint in wet sand", weight: 34 },
      { answer: "A shell impression in clay", weight: 16 },
      { answer: "A trail of sea foam", weight: 8 }
    ],
    correctAnswer: "A footprint in wet sand",
    clues: [
      { text: "My edges are grains you could brush away with your thumb.", eliminates: ["A shadow on the shore"] },
      { text: "The guest left five small dents ahead of one long hollow.", eliminates: ["A shell impression in clay"] },
      { text: "My guest can make another copy with every step.", eliminates: ["A trail of sea foam"] }
    ],
    expectedGainsBps: [1662, 2236, 1905]
  },
  {
    id: "paper-orbit",
    title: "Paper Orbit",
    prompt: "Every winter I lose my last room. Someone hangs a new house in my place, and its first room opens on the same wall. What am I?",
    candidates: [
      { answer: "A wall calendar", weight: 40 },
      { answer: "A folded map", weight: 38 },
      { answer: "A birdhouse", weight: 15 },
      { answer: "An advent calendar", weight: 7 }
    ],
    correctAnswer: "A wall calendar",
    clues: [
      { text: "My rooms each have about thirty numbered squares.", eliminates: ["A folded map", "A birdhouse"] },
      { text: "At least one room is called July.", eliminates: ["An advent calendar"] },
      { text: "The last room closes when December ends.", eliminates: [] }
    ],
    expectedGainsBps: [4511, 1489, 0]
  },
  {
    id: "last-passenger",
    title: "Last Passenger",
    prompt: "I travel down the hall only after you do. I arrive in pieces, a little smaller each time, and never need a door opened. What am I?",
    candidates: [
      { answer: "A shadow", weight: 45 },
      { answer: "An echo", weight: 31 },
      { answer: "A draft", weight: 16 },
      { answer: "A scent", weight: 8 }
    ],
    correctAnswer: "An echo",
    clues: [
      { text: "People hear me without seeing anything move.", eliminates: ["A shadow"] },
      { text: "A clap can send me ahead and bring me back.", eliminates: ["A draft", "A scent"] },
      { text: "My trip is made by reflections off hard surfaces.", eliminates: [] }
    ],
    expectedGainsBps: [1136, 4364, 0]
  }
];

export function getRiddle(id: string): Riddle {
  const riddle = riddles.find((entry) => entry.id === id);
  if (!riddle) throw new Error("Choose borrowed-shape, paper-orbit, or last-passenger.");
  return riddle;
}
