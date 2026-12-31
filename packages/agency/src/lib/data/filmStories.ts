/** Authored scenarios, not claims of live client execution. Keep evidence labels with each film. */
export interface FilmStory {
  id: string;
  name: string;
  title: string;
  desc: string;
  where: string;
  prompt: string;
  plan: string;
  action: string;
  result: string;
  deliver: string;
  source: string;
  sourceLabel: string;
  proof: string;
  duration: number;
  status: string;
  video: string | null;
  composition: string | null;
  poster?: string;
  captions?: string;
  chapters?: readonly number[];
}
export const filmStories: readonly FilmStory[] = [
  {
    "id": "websites",
    "name": "Websites",
    "title": "Maverick X: complex work, clear from the first page.",
    "desc": "A complicated business doesn\u2019t need a complicated site. We build clear pages, test them on phones, and leave your team with something it can edit.",
    "where": "Browser \u2192 agent workspace \u2192 responsive site",
    "prompt": "Explain what we do, and make the next step obvious.",
    "plan": "Read the existing site, trim the clutter, build responsive pages, and test the inquiry path.",
    "action": "Page structure \u2192 content \u2192 browser review",
    "result": "Clear pages visitors can act on.",
    "deliver": "Working pages, editable content, and a documented handoff.",
    "source": "https://www.maverickx.com/",
    "sourceLabel": "Visit Maverick X",
    "proof": "Recorded public Maverick X browsing: industry selection, PetroX solution tabs and contact entry. No form was submitted. This shows the website, not an agent development session or a measured business outcome.",
    "duration": 24.17,
    "status": "Recorded website walkthrough",
    "video": "/films/maverick-client-study.mp4",
    "poster": "/films/maverick-recording-poster.jpg",
    "captions": "/films/maverick-recording.vtt",
    "chapters": [0, 7, 15],
    "composition": "/films/websites/index.html"
  },
  {
    "id": "forms",
    "name": "Forms & intake",
    "title": "Forms that stop wasting the first ten minutes.",
    "desc": "Nobody enjoys retyping a wiped form because one field disliked a space. We put rules beside each input, save drafts, and send complete packets to your team.",
    "where": "Submission form \u2192 validation \u2192 review",
    "prompt": "Tell me what\u2019s missing before I submit, and don\u2019t erase my draft.",
    "plan": "Check required fields early, explain fixes beside the input, and save the draft.",
    "action": "Required fields \u2192 validation \u2192 review packet",
    "result": "A complete submission, ready for human review.",
    "deliver": "Validated intake, plain error messages, and direct routing.",
    "source": "https://github.com/createsomethingtoday/create-something-monorepo/tree/main/apps/marketplace-template-submission-cloud",
    "sourceLabel": "Inspect the form implementation",
    "proof": "Storyboard using synthetic content. Implementation source is linked; no submission is sent.",
    "duration": 24,
    "status": "Animated storyboard",
    "video": null,
    "composition": "/films/forms/index.html"
  },
  {
    "id": "systems",
    "name": "AI-native systems",
    "title": "Make the agent check its work first.",
    "desc": "Models sound confident even when guessing. We wire the agent to source checks, narrow its permissions, and require proof before any edit lands.",
    "where": "Agent session \u2192 Ground MCP \u2192 evidence",
    "prompt": "Check the files before suggesting a single edit.",
    "plan": "The agent calls Ground, inspects the comparison, and returns source evidence before proposing a change.",
    "action": "Request \u2192 tool call \u2192 source \u2192 evidence",
    "result": "Verified findings before anyone touches the code.",
    "deliver": "Connected workflows, narrow permissions, and an inspectable work record.",
    "source": "/products/ground",
    "sourceLabel": "Explore Ground",
    "proof": "Authored agent conversation with an actual Ground MCP result on synthetic files. No files were changed.",
    "duration": 38,
    "status": "Rendered demonstration",
    "video": "/films/ground.mp4",
    "poster": "/films/ground-poster.png",
    "captions": "/films/ground.vtt",
    "chapters": [0, 8, 27],
    "composition": null
  },
  {
    "id": "algorithms",
    "name": "Algorithms",
    "title": "Don\u2019t ask a chatbot to do shift math.",
    "desc": "Scheduling and allocation rules belong in code you can test, not lucky prompts. Change one constraint, see what moves, and review the proposal before anyone gets booked.",
    "where": "Operator brief \u2192 constraints \u2192 proposed schedule",
    "prompt": "Find an open slot without breaking our coverage rules.",
    "plan": "Read availability, check coverage rules and conflicts, and return ranked options for a person to pick.",
    "action": "Availability \u2192 constraints \u2192 candidate slots",
    "result": "A schedule proposal you can check, not a guess.",
    "deliver": "A testable scheduling tool, explicit rules, and visible limits.",
    "source": "https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/schedule-mcp",
    "sourceLabel": "Inspect the scheduling tools",
    "proof": "Illustrative scheduling scenario. No solver output or live booking is claimed.",
    "duration": 24,
    "status": "Animated storyboard",
    "video": null,
    "composition": "/films/algorithms/index.html"
  },
  {
    "id": "education",
    "name": "Education / PCN",
    "title": "PCN: a quiet studio for learning the craft.",
    "desc": "A private space for teams learning agentic engineering without the hype. Practical exercises, the working tools underneath, and methods your team can repeat.",
    "where": "Lesson \u2192 agent workspace \u2192 applied exercise",
    "prompt": "Walk me through this method on a task from my own week.",
    "plan": "Open the exercise, leave the judgment call with the learner, and review the output together.",
    "action": "Learn \u2192 attempt \u2192 feedback \u2192 reuse",
    "result": "A working habit your team can repeat.",
    "deliver": "Focused lessons, applied exercises, and reusable working methods.",
    "source": "https://private.createsomething.agency",
    "sourceLabel": "Explore PCN",
    "proof": "Recorded PCN landing page and its local-only network preview. This is a product overview, not a member lesson or a recording of network creation.",
    "duration": 16.43,
    "status": "Recorded product overview",
    "video": "/films/pcn-demo.mp4",
    "poster": "/films/pcn-poster.jpg",
    "captions": "/films/pcn.vtt",
    "chapters": [0, 5, 13],
    "composition": "/films/education/index.html"
  },
  {
    "id": "video",
    "name": "Video development",
    "title": "Show the wiring instead of a sizzle reel.",
    "desc": "Fast cuts hide how software behaves. We follow one request with a steady camera and plain labels so the mechanism clicks on the first watch.",
    "where": "Story \u2192 Draw / motion source \u2192 HyperFrames",
    "prompt": "Show what happens after someone clicks run.",
    "plan": "Storyboard the sequence, keep the same objects in view, and pace every move to the explanation.",
    "action": "Storyboard \u2192 editable motion \u2192 render \u2192 review",
    "result": "A clear film you can edit when the product changes.",
    "deliver": "Editable motion source files and a reviewed film.",
    "source": "https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/motion-studio",
    "sourceLabel": "Explore the motion implementation",
    "proof": "Storyboard of the production workflow. Ground is a completed HyperFrames film; Draw footage is not shown as captured evidence.",
    "duration": 24,
    "status": "Animated storyboard",
    "video": null,
    "composition": "/films/video/index.html"
  },
  {
    "id": "webflow",
    "name": "Webflow development",
    "title": "Cato: one tidy shelf for supply chain research.",
    "desc": "Publishing shouldn\u2019t require a developer on standby. We built Cato\u2019s Insights Hub with structured Webflow components so research, reports, and newsroom pieces live in one maintainable place.",
    "where": "Designer / CMS \u2192 agent-assisted build \u2192 browser",
    "prompt": "Make this collection simple enough for our editor to update without breaking the layout.",
    "plan": "Inspect the components and CMS fields, propose the most direct fix, and test both editor and visitor views.",
    "action": "Content model \u2192 component \u2192 editor review",
    "result": "An editorial workflow editors can publish without a developer on call.",
    "deliver": "Structured Webflow components, CMS-driven pages, and maintainable site behavior.",
    "source": "https://www.catosupply.com/insights",
    "sourceLabel": "Explore Cato Insights Hub",
    "proof": "Recorded public Insights Hub: filter content by type and open a published article. CREATE SOMETHING built the Hub with Webflow components. This recording shows the visitor experience; it does not show the editor.",
    "duration": 16.93,
    "status": "Recorded website walkthrough",
    "video": "/films/cato-client-study.mp4",
    "poster": "/films/cato-recording-poster.jpg",
    "captions": "/films/cato-recording.vtt",
    "chapters": [0, 7, 15],
    "composition": "/films/webflow/index.html"
  }
];
export const featuredHero = {
 id: 'request-review', video: '/films/hero-panel.mp4', productPoster: '/films/hero-panel-poster.png', poster: '/films/hero.webp',
 title: 'Your next step, already prepared.', description: 'We build the tools and workflows that help agents do useful work, while the final call stays with your team.',
 alt: 'An illustrative agent prepares client onboarding, checks sources and waits for a person to approve the checklist.',
 destination: '/#work', label: 'Explore what we can build', evidence: 'Illustrative workflow · synthetic client'
} as const;
