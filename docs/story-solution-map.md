# Story Decoder: Solution Map

## Purpose

The Story Decoder turns a submitted story into a structured reflection. It is intended to help a person organize what they shared and consider possible next steps. It is not a clinical assessment, diagnosis, or substitute for professional support.

## Response structure

The Edge Function requests and normalizes the following sections:

- **Overview:** a short reflection on the overall account.
- **Experience timeline:** up to five events.
- **Emotions:** up to six emotions mentioned or reasonably reflected in the account.
- **Possible behavior patterns:** up to five tentative patterns, each with story evidence.
- **Strengths and reflection areas:** bounded lists.
- **Story points:** up to five distinct themes. Each includes a point title, faithful summary of what the user said, tentative possible meaning, evidence from the story, up to three possible solutions, and one small first step.
- **Personal action plan:** up to five prioritized steps, each with timing and a signal that may indicate progress.
- **Gentle note:** non-clinical limitation reminder.

If the story does not support a problem interpretation, the model is instructed not to invent one. Solutions are options, not guarantees.

## Output safety

- The backend normalizes the model response before returning it.
- Arrays and strings have explicit maximum lengths.
- Malformed objects, arrays, and scalar values are safely defaulted.
- The frontend renders model-provided text through textContent, not HTML interpolation.
- The frontend describes interpretations as possibilities, not facts.

These measures bound and safely display model output; they do not establish that an interpretation is accurate or that a suggested solution is suitable for every person.

## Privacy

The existing Story Decoder flow sends the story and, when supplied, voice audio to the configured AI provider for processing. The current application code states that the story is not saved in the THE HUMAN CODE application database. Provider processing and retention are governed by the provider's terms and the app's published privacy disclosures. The optional illustrative image feature may send a derived prompt to the configured image provider.

Do not describe this as zero data retention or claim that provider-side processing can be recalled after submission.

## QA acceptance

- [ ] Text-only story returns a valid structured response.
- [ ] Voice-only story returns a valid structured response after transcription.
- [ ] Mixed text and voice story returns a valid structured response.
- [ ] Stories with several themes produce distinct story points without unsupported facts.
- [ ] A story without a clear problem does not receive invented problems.
- [ ] Malformed model output is normalized safely.
- [ ] Long model output is truncated to the documented bounds.
- [ ] Mobile and desktop layouts remain readable.
- [ ] User withdrawal/abort prevents late results being rendered in the current session.
- [ ] Real provider tests verify the deployed model supports the requested strict JSON schema.

## Release status

Draft implementation only. It depends on the consent-audit draft base and is not deployed to production. CI execution is not yet confirmed. Complete browser, provider, privacy, and integration testing before making this feature public.
