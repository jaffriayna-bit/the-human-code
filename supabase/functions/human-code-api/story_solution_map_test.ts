import { normalizeStoryAnalysis } from "./story_output.ts";
const backend = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const frontend = await Deno.readTextFile(new URL("../../../story.js", import.meta.url));

Deno.test("Story Decoder schema requires structured story points and action plan", () => {
  for (const key of ["story_points", "action_plan", "possible_meaning", "evidence", "solutions", "first_step", "success_signal"]) {
    if (!backend.includes(key)) throw new Error("Missing structured output field: " + key);
  }
  if (!backend.includes("normalizeStoryAnalysis(analysis)")) throw new Error("Bounded output normalizer is not used.");
});

Deno.test("Story Decoder normalizer bounds untrusted AI arrays and strings", () => {
  const points = Array.from({ length: 9 }, (_, i) => ({
    point_id: "id-" + i,
    point: "p".repeat(500),
    what_you_said: "w".repeat(900),
    possible_meaning: "m".repeat(900),
    evidence: "e".repeat(900),
    solutions: ["a".repeat(400), "b".repeat(400), "c".repeat(400), "d".repeat(400)],
    first_step: "f".repeat(500),
  }));
  const result = normalizeStoryAnalysis({
    overview: "o".repeat(7000),
    story_points: points,
    action_plan: Array.from({ length: 8 }, () => ({
      step: "s".repeat(500), timing: "t".repeat(200), success_signal: "g".repeat(400),
    })),
    emotions: ["x".repeat(200), "fear"],
  });
  if (result.story_points.length !== 5) throw new Error("Story points are not bounded.");
  if (result.story_points[0].point.length !== 240) throw new Error("Point text is not bounded.");
  if (result.story_points[0].solutions.length !== 3 || result.story_points[0].solutions[0].length !== 300) throw new Error("Solutions are not bounded.");
  if (result.action_plan.length !== 5 || result.action_plan[0].step.length !== 400) throw new Error("Action plan is not bounded.");
  if (result.overview.length !== 6000 || result.emotions[0].length !== 120) throw new Error("Top-level strings are not bounded.");
});

Deno.test("Story Decoder normalizer safely handles malformed model output", () => {
  const result = normalizeStoryAnalysis({
    story_points: [null, "untrusted", { point: 9, solutions: "not-an-array" }],
    action_plan: [false, { step: 12 }],
    overview: { unexpected: "object" },
  });
  if (result.story_points.length !== 3) throw new Error("Malformed entries should be safely normalized.");
  if (result.story_points[0].point !== "" || result.story_points[0].solutions.length !== 0) throw new Error("Malformed story point was not safely defaulted.");
  if (result.action_plan[0].step !== "" || result.overview !== "") throw new Error("Malformed top-level data was not safely defaulted.");
});

Deno.test("Story Decoder renders user-derived AI content as text, not HTML", () => {
  for (const label of ["Your Story: Problem-to-Solution Map", "What you shared", "What it may mean", "Evidence from your story", "Possible ways forward", "Your Personal Action Plan"]) {
    if (!frontend.includes(label)) throw new Error("Missing UI section: " + label);
  }
  if (!frontend.includes("p.textContent=String(value)") || !frontend.includes("li.textContent=String(value)")) {
    throw new Error("Dynamic story content must be rendered with textContent.");
  }
  if (frontend.includes('innerHTML=String(item.')) throw new Error("Unsafe dynamic HTML interpolation detected.");
});

Deno.test("Story Decoder explains that interpretations are tentative", () => {
  if (!frontend.includes("Interpretations are possibilities, not facts.")) {
    throw new Error("The user-facing uncertainty notice is missing.");
  }
  if (!backend.includes("possible_meaning must be clearly tentative, not fact")) {
    throw new Error("The AI prompt does not require tentative interpretations.");
  }
});
