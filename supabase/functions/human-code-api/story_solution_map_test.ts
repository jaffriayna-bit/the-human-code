const backend = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const frontend = await Deno.readTextFile(new URL("../../../story.js", import.meta.url));

Deno.test("Story Decoder schema requires structured story points and action plan", () => {
  for (const key of ["story_points", "action_plan", "possible_meaning", "evidence", "solutions", "first_step", "success_signal"]) {
    if (!backend.includes(key)) throw new Error("Missing structured output field: " + key);
  }
  if (!backend.includes('max_completion_tokens: 2800')) throw new Error("Story output token budget was not updated.");
});

Deno.test("Story Decoder limits generated points, solutions, and action steps", () => {
  for (const contract of [
    "safeArray(analysis.story_points, 5)",
    "safeArray(item?.solutions, 3)",
    "safeArray(analysis.action_plan, 5)",
    ".slice(0, 600)",
    ".slice(0, 500)",
  ]) {
    if (!backend.includes(contract)) throw new Error("Missing bounded output contract: " + contract);
  }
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
