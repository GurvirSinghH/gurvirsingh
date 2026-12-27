/**
 * What I am learning right now. Shown on the Learning page, in the "Currently learning"
 * section of the home page and on the About page. What I am interested in more broadly
 * is `site.interests` in src/data/site.ts.
 *
 *   link  Optional page for the course or material, shown as a link under the note.
 */

export interface LearningTopic {
  topic: string;
  note: string;
  link?: { label: string; url: string };
}

export const learning: LearningTopic[] = [
  {
    topic: "Physics-informed ML",
    note: "How machine learning can be combined with physical knowledge and mathematical models, so a model respects the physics even where data runs out.",
  },
  {
    topic: "LLM interpretability",
    note: "How language models work on the inside, through a research proposal that asks whether a model can report a concept that was injected into it.",
  },
  {
    topic: "Web development",
    note: "Designing and building websites properly, from layout and styling to putting them live, by building real ones.",
  },
];
