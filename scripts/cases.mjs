// Shared test-case definitions: used by the generator and the benchmark.

export const CASES = [
  {
    file: 'testdata/case1-affordance.csv',
    topic: 'affordances',
    question: 'In your own words, what is an affordance? Give an example.',
    themes: [
      {
        label: 'correct',
        description:
          'Correct understanding: an affordance is the relationship between the properties of an object and the capabilities of a user that determines what actions the user perceives as possible (e.g. a chair affords sitting, a handle affords pulling).',
      },
      {
        label: 'misconception-aesthetics',
        description:
          'Misconception: the student thinks an affordance is about visual attractiveness, beauty, styling or aesthetic appeal of a design.',
      },
      {
        label: 'misconception-signifier',
        description:
          'Misconception: the student confuses affordance with signifier — they describe labels, arrows, signs, icons or instructions that TELL the user what to do, rather than action possibilities themselves.',
      },
      {
        label: 'partial-examples-only',
        description:
          'Partial understanding: the student only lists examples (door handles, buttons, knobs) without explaining the underlying concept of action possibilities at all.',
      },
    ],
  },
  {
    file: 'testdata/case2-feedback.csv',
    topic: 'feedback',
    question: 'What is feedback in design, and why does it matter? Give an example.',
    themes: [
      {
        label: 'correct',
        description:
          'Correct understanding: feedback is the system immediately communicating the result or status of a user’s action (e.g. a button click sound, a progress bar, an elevator light), so the user knows the action was registered.',
      },
      {
        label: 'misconception-user-reviews',
        description:
          'Misconception: the student thinks feedback means collecting user opinions, reviews, surveys or comments about a product after using it.',
      },
      {
        label: 'misconception-speed',
        description:
          'Misconception: the student thinks feedback just means how fast or responsive or performant a system is, conflating it with system speed.',
      },
      {
        label: 'partial-example-only',
        description:
          'Partial understanding: the student only gives an example of feedback (e.g. "like when a button lights up") with no explanation of what feedback is or why it matters.',
      },
    ],
  },
  {
    file: 'testdata/case3-respiratory.csv',
    topic: 'respiratory diagnosis',
    handwritten: true, // authored by hand — the generator must not overwrite it
    question:
      'After a 12-hour long-haul flight, a 45-year-old passenger suddenly develops shortness of breath and a sharp chest pain that worsens when breathing in. What is the most likely diagnosis? Explain your reasoning.',
    themes: [
      {
        label: 'correct',
        description:
          'Correct diagnosis: pulmonary embolism — prolonged immobility during the flight causes a deep-vein thrombosis in the legs; the clot embolizes to the lungs, producing sudden shortness of breath and pleuritic chest pain (worse on inspiration).',
      },
      {
        label: 'misconception-cardiac',
        description:
          'Misconception: the student attributes the symptoms to a primary heart problem (heart attack / myocardial infarction, angina, stress straining the heart), missing the immobility-and-clot mechanism.',
      },
      {
        label: 'misconception-infection',
        description:
          'Misconception: the student attributes the symptoms to a respiratory infection caught on the plane (pneumonia, bronchitis, germy recycled cabin air), even though infections do not appear suddenly within hours.',
      },
    ],
  },
];

export const NONE_DESCRIPTION =
  'Answers that fit none of the themes: off-topic, "I don’t know", jokes, complaints about the course, or answers about an unrelated topic entirely.';
