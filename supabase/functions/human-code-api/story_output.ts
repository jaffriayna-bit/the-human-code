type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

function text(value: unknown, max: number, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  return value.slice(0, max);
}

function list(value: unknown, max: number): unknown[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

function textList(value: unknown, maxItems: number, maxLength: number): string[] {
  return list(value, maxItems).map((item) => text(item, maxLength)).filter(Boolean);
}

/**
 * Bounds and normalizes untrusted model output before returning it to the browser.
 * This is a shape/size guard, not a truth or clinical-validity check.
 */
export function normalizeStoryAnalysis(value: unknown) {
  const analysis = record(value);
  return {
    overview: text(analysis.overview, 6000),
    events: list(analysis.events, 5).map((item) => {
      const event = record(item);
      return { stage: text(event.stage, 120), detail: text(event.detail, 500) };
    }),
    emotions: textList(analysis.emotions, 6, 120),
    possible_patterns: list(analysis.possible_patterns, 5).map((item) => {
      const pattern = record(item);
      return { pattern: text(pattern.pattern, 240), evidence: text(pattern.evidence, 500) };
    }),
    strengths: textList(analysis.strengths, 5, 240),
    reflection_areas: textList(analysis.reflection_areas, 5, 240),
    takeaways: textList(analysis.takeaways, 4, 300),
    story_points: list(analysis.story_points, 5).map((item, index) => {
      const point = record(item);
      return {
        point_id: text(point.point_id, 40, "point-" + (index + 1)),
        point: text(point.point, 240),
        what_you_said: text(point.what_you_said, 600),
        possible_meaning: text(point.possible_meaning, 600),
        evidence: text(point.evidence, 500),
        solutions: textList(point.solutions, 3, 300),
        first_step: text(point.first_step, 300),
      };
    }),
    action_plan: list(analysis.action_plan, 5).map((item) => {
      const step = record(item);
      return {
        step: text(step.step, 400),
        timing: text(step.timing, 120),
        success_signal: text(step.success_signal, 300),
      };
    }),
    gentle_note: text(
      analysis.gentle_note,
      600,
      "This is a reflective interpretation, not a clinical assessment.",
    ),
  };
}
