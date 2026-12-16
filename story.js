(() => {
  const form = document.getElementById("storyDraftForm");
  if (!form) return;
  const typeButtons = [...document.querySelectorAll(".story-type")];
  const voiceTools = document.getElementById("storyVoiceTools");
  const textArea = document.getElementById("storyText");
  const message = document.getElementById("storyDraftMessage");
  const preview = document.getElementById("storyDraftPreview");
  const labels = {
    written: "Write Your Story",
    voice: "Voice Your Story",
    life: "Life Experience",
    emotional: "Emotional Experience",
    relationship: "Relationship & Social Experience"
  };
  let selectedType = "written";
  let recorder = null, stream = null, chunks = [], audioUrl = "";
  let audioBlob = null;
  const start = document.getElementById("storyRecordStart");
  const stop = document.getElementById("storyRecordStop");
  const clear = document.getElementById("storyAudioClear");
  const audio = document.getElementById("storyAudioPreview");
  const status = document.getElementById("storyVoiceStatus");
  const release = () => { if(stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
  typeButtons.forEach(button => button.addEventListener("click", () => {
    selectedType = button.dataset.storyType;
    typeButtons.forEach(item => {
      const active = item === button;
      item.classList.toggle("selected", active);
      item.setAttribute("aria-pressed", String(active));
    });
    voiceTools.classList.toggle("hidden", selectedType !== "voice");
    if (selectedType === "voice") textArea.placeholder = "You can add notes here alongside your voice recording.";
    else textArea.placeholder = "Start wherever it feels comfortable. Share only what you choose.";
  }));
  start.addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      status.textContent = "Voice recording is not supported in this browser.";
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:true});
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.addEventListener("dataavailable", event => { if(event.data.size) chunks.push(event.data); });
      recorder.addEventListener("stop", () => {
        audioBlob = new Blob(chunks, {type: recorder.mimeType || "audio/webm"});
        if(audioUrl) URL.revokeObjectURL(audioUrl);
        audioUrl = URL.createObjectURL(audioBlob);
        audio.src = audioUrl;
        audio.classList.remove("hidden");
        clear.disabled = false;
        status.textContent = "Recording ready for local preview. It has not been uploaded.";
        release();
        start.disabled = false;
        stop.disabled = true;
      });
      recorder.start();
      start.disabled = true;
      stop.disabled = false;
      status.textContent = "Recording… Select Stop when finished.";
    } catch(error) {
      status.textContent = error.name === "NotAllowedError" ? "Microphone permission was not granted." : "Could not start recording.";
      release();
    }
  });
  stop.addEventListener("click", () => {
    if(recorder?.state === "recording") recorder.stop();
  });
  clear.addEventListener("click", () => {
    audio.pause(); audio.removeAttribute("src"); audio.classList.add("hidden");
    if(audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = ""; audioBlob = null; clear.disabled = true;
    status.textContent = "Local recording preview removed.";
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const story = textArea.value.trim();
    if(!story && !audioBlob) {
      message.textContent = "Please write your story or add a voice recording first.";
      return;
    }
    if(!document.getElementById("storyPrivacyConfirm").checked) {
      message.textContent = "Please confirm that you understand this is a draft preview only.";
      return;
    }
    preview.replaceChildren();
    const heading = document.createElement("h3");
    heading.textContent = "Your story draft";
    const kind = document.createElement("p");
    kind.textContent = "Category: " + labels[selectedType];
    const body = document.createElement("p");
    body.textContent = story || "Voice recording attached for local preview.";
    preview.append(heading, kind, body);
    if(audioBlob) {
      const note = document.createElement("p");
      note.textContent = "A voice recording is available in the local preview above.";
      preview.append(note);
    }
    preview.classList.remove("hidden");
    message.textContent = "Preview only: this story has not been uploaded, saved, or analyzed by AI.";
  });
  window.addEventListener("beforeunload", release);
})();