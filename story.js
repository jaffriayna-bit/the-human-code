(() => {
  const form=document.getElementById("storyDraftForm"); if(!form)return;
  const buttons=[...document.querySelectorAll(".story-type")], voiceTools=document.getElementById("storyVoiceTools");
  const textArea=document.getElementById("storyText"), message=document.getElementById("storyDraftMessage"), preview=document.getElementById("storyDraftPreview");
  const labels={written:"Write Your Story",voice:"Voice Your Story",life:"Life Experience",emotional:"Emotional Experience",relationship:"Relationship & Social Experience"};
  let selected="written",recorder=null,stream=null,chunks=[],audioBlob=null,audioUrl="";
  const start=document.getElementById("storyRecordStart"),stop=document.getElementById("storyRecordStop"),clear=document.getElementById("storyAudioClear"),audio=document.getElementById("storyAudioPreview"),status=document.getElementById("storyVoiceStatus"),submit=document.getElementById("storyPreviewButton");
  const release=()=>{if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;};
  buttons.forEach(b=>b.addEventListener("click",()=>{selected=b.dataset.storyType;buttons.forEach(x=>{const on=x===b;x.classList.toggle("selected",on);x.setAttribute("aria-pressed",String(on));});voiceTools.classList.toggle("hidden",selected!=="voice");}));
  start.addEventListener("click",async()=>{if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status.textContent="Voice recording is not supported in this browser.";return;}try{stream=await navigator.mediaDevices.getUserMedia({audio:true});chunks=[];recorder=new MediaRecorder(stream);recorder.addEventListener("dataavailable",e=>{if(e.data.size)chunks.push(e.data);});recorder.addEventListener("stop",()=>{audioBlob=new Blob(chunks,{type:recorder.mimeType||"audio/webm"});if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl=URL.createObjectURL(audioBlob);audio.src=audioUrl;audio.classList.remove("hidden");clear.disabled=false;status.textContent="Recording ready. It will be sent only when you submit with consent.";release();start.disabled=false;stop.disabled=true;});recorder.start();start.disabled=true;stop.disabled=false;status.textContent="Recording…";}catch(e){status.textContent=e.name==="NotAllowedError"?"Microphone permission was not granted.":"Could not start recording.";release();}});
  stop.addEventListener("click",()=>{if(recorder?.state==="recording")recorder.stop();});
  clear.addEventListener("click",()=>{audio.pause();audio.removeAttribute("src");audio.classList.add("hidden");if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl="";audioBlob=null;clear.disabled=true;status.textContent="Recording removed."});
  const toBase64=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(",")[1]||"");r.onerror=reject;r.readAsDataURL(blob);});
  const section=(heading,items,fmt)=>{if(!Array.isArray(items)||!items.length)return;const sec=document.createElement("section"),h=document.createElement("h3"),ul=document.createElement("ul");h.textContent=heading;sec.append(h);items.forEach(v=>{const li=document.createElement("li");li.textContent=fmt?fmt(v):String(v);ul.append(li);});sec.append(ul);preview.append(sec);};
  form.addEventListener("submit",async e=>{e.preventDefault();const story=textArea.value.trim(),consent=document.getElementById("storyPrivacyConfirm").checked;if(!story&&!audioBlob){message.textContent="Please write your story or add a voice recording first.";return;}if(!consent){message.textContent="Please confirm consent before submitting.";return;}if(story.length>12000||(audioBlob&&audioBlob.size>6*1024*1024)){message.textContent="Please shorten the story or voice recording (under 6 MB).";return;}submit.disabled=true;submit.textContent="Analyzing…";message.textContent="Your story is being processed for AI reflection.";preview.classList.add("hidden");try{const payload={action:"story_decode",consent:true,consent_version:"2027-01-02-v1",category:labels[selected],title:document.getElementById("storyTitle").value.trim(),story};if(audioBlob){payload.audio_base64=await toBase64(audioBlob);payload.audio_mime_type=audioBlob.type||"audio/webm";}const authClient=window.humanCodeAuthClient;if(!authClient)throw new Error("Please log in before using Story Decoder.");const {data:{session}}=await authClient.auth.getSession();if(!session?.access_token)throw new Error("Your session has expired. Please log in again.");const response=await fetch("https://ebygvxayxgugnbplqbnt.supabase.co/functions/v1/human-code-api",{method:"POST",headers:{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVieWd2eGF5eGd1Z25nbnBscWJudCIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzk1NjE3MzU2LCJleHAiOjIxMTExOTMzNTZ9.IJCYoTKlN7OW1bFsy90zbdXgHGeggTnlSz01OWkB3ds","Authorization":"Bearer "+session.access_token},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Analysis could not be completed.");const data=result.analysis||{};preview.replaceChildren();if(data.visualization_image){const visual=document.createElement("figure");visual.className="story-visualization";const image=document.createElement("img");image.src=data.visualization_image;image.alt="AI-generated illustrative visualization of the submitted story";image.loading="lazy";image.style.cssText="width:100%;height:auto;border-radius:14px;display:block";const caption=document.createElement("figcaption");caption.className="notice";caption.textContent="AI-generated illustrative image — not a photograph of real events or people.";visual.append(image,caption);preview.append(visual);}const h=document.createElement("h3");h.textContent="Your Story Reflection";const p=document.createElement("p");p.textContent=data.overview||"Your reflection is ready.";preview.append(h,p);section("Experience timeline",data.events,x=>[x.stage,x.detail].filter(Boolean).join(" — "));section("Emotions mentioned",data.emotions);section("Possible behavior patterns",data.possible_patterns,x=>[x.pattern,x.evidence?"Evidence: "+x.evidence:""].filter(Boolean).join(" — "));section("Strengths",data.strengths);section("Areas to reflect on",data.reflection_areas);section("Key takeaways",data.takeaways);
  const points=Array.isArray(data.story_points)?data.story_points:[];
  if(points.length){
    const wrap=document.createElement("section");wrap.className="story-solution-map";
    const heading=document.createElement("h3");heading.textContent="Your Story: Problem-to-Solution Map";wrap.append(heading);
    const intro=document.createElement("p");intro.textContent="Each card separates what you shared from a possible interpretation and practical next steps. Interpretations are possibilities, not facts.";wrap.append(intro);
    points.forEach((item,index)=>{
      const card=document.createElement("article");card.className="story-point-card";
      const title=document.createElement("h4");title.textContent=String(item.point||"Story point "+(index+1));card.append(title);
      const fields=[["What you shared",item.what_you_said],["What it may mean",item.possible_meaning],["Evidence from your story",item.evidence]];
      fields.forEach(([label,value])=>{if(!value)return;const h=document.createElement("h5");h.textContent=label;const p=document.createElement("p");p.textContent=String(value);card.append(h,p);});
      if(Array.isArray(item.solutions)&&item.solutions.length){const h=document.createElement("h5");h.textContent="Possible ways forward";const ul=document.createElement("ul");item.solutions.slice(0,3).forEach(value=>{const li=document.createElement("li");li.textContent=String(value);ul.append(li);});card.append(h,ul);}
      if(item.first_step){const p=document.createElement("p");p.className="notice";p.textContent="A small first step: "+String(item.first_step);card.append(p);}
      wrap.append(card);
    });
    preview.append(wrap);
  }
  const plan=Array.isArray(data.action_plan)?data.action_plan:[];
  if(plan.length){const sec=document.createElement("section");sec.className="story-action-plan";const h=document.createElement("h3");h.textContent="Your Personal Action Plan";sec.append(h);const ol=document.createElement("ol");plan.slice(0,5).forEach(item=>{const li=document.createElement("li");const step=document.createElement("p");step.textContent=String(item.step||"");li.append(step);if(item.timing){const timing=document.createElement("p");timing.className="notice";timing.textContent="When: "+String(item.timing);li.append(timing);}if(item.success_signal){const signal=document.createElement("p");signal.textContent="How you’ll know it helped: "+String(item.success_signal);li.append(signal);}ol.append(li);});sec.append(ol);preview.append(sec);}
  const note=document.createElement("p");note.className="notice";note.textContent=data.gentle_note||"This is a non-clinical reflection, not a diagnosis.";preview.append(note);preview.classList.remove("hidden");message.textContent=result.notice||"Analysis complete. Story is not saved in the app database.";}catch(err){message.textContent=err.message||"Something went wrong. Please try again.";}finally{submit.disabled=false;submit.innerHTML="Analyze my story <span>→</span>";}});

  // Optional AI Voice Conversation: browser speech recognition + authenticated Groq replies.
  const voicePanel=document.createElement("section");
  voicePanel.id="humanCodeVoiceChat";
  voicePanel.className="panel";
  voicePanel.innerHTML='<p class="eyebrow">AI VOICE CONVERSATION</p><h2>Talk with THE HUMAN CODE</h2><p class="notice">Speak naturally and hear an AI response. Speech is converted to text by your browser speech-recognition service; the resulting transcript or typed message is sent to Groq AI for a reply. This is non-clinical and is not saved in the app database.</p><label class="consent"><input id="hcVoiceConsent" type="checkbox"><span>I consent to send my typed message or speech-recognized transcript to Groq AI for a response. I understand that the browser speech-recognition service may process my speech to create the transcript.</span></label><div class="quizfoot"><button id="hcVoiceStart" class="primary" type="button">Start speaking</button><button id="hcVoiceStop" class="ghost" type="button" disabled>Stop</button></div><p id="hcVoiceStatus" class="voice-status" role="status">Tap Start speaking, allow microphone access, and talk.</p><div id="hcVoiceTranscript" class="notice"></div><div id="hcVoiceReply" class="story-preview" aria-live="polite"></div><div class="quizfoot"><input id="hcVoiceTyped" type="text" maxlength="3000" placeholder="Or type a message…" style="flex:1;min-width:0"><button id="hcVoiceSend" class="ghost" type="button">Send</button></div><button id="hcVoiceMute" class="ghost" type="button">Mute spoken replies</button>';
  document.getElementById("storyDecoding").after(voicePanel);
  const vStart=voicePanel.querySelector("#hcVoiceStart"),vStop=voicePanel.querySelector("#hcVoiceStop"),vStatus=voicePanel.querySelector("#hcVoiceStatus"),vTranscript=voicePanel.querySelector("#hcVoiceTranscript"),vReply=voicePanel.querySelector("#hcVoiceReply"),vTyped=voicePanel.querySelector("#hcVoiceTyped"),vSend=voicePanel.querySelector("#hcVoiceSend"),vMute=voicePanel.querySelector("#hcVoiceMute");
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  let recognition=null, voiceHistory=[],voiceMuted=false,voiceBusy=false;
  vMute.addEventListener("click",()=>{voiceMuted=!voiceMuted;vMute.textContent=voiceMuted?"Enable spoken replies":"Mute spoken replies";if(voiceMuted&&window.speechSynthesis)window.speechSynthesis.cancel();});
  const voiceConsent=voicePanel.querySelector("#hcVoiceConsent");
  let voiceConsentEpoch=0,voiceRequestController=null;
  voiceConsent.addEventListener("change",()=>{
    if(voiceConsent.checked)return;
    voiceConsentEpoch++;
    if(recognition){try{recognition.abort();}catch{}recognition=null;}
    if(voiceRequestController){voiceRequestController.abort();voiceRequestController=null;}
    voiceHistory=[];
    voiceBusy=false;
    vTranscript.textContent="";
    vReply.textContent="";
    vStatus.textContent="Consent withdrawn. Local conversation cleared; requests already received by providers cannot be recalled.";
    if(window.speechSynthesis)window.speechSynthesis.cancel();
    vStart.disabled=false;vStop.disabled=true;vSend.disabled=false;
  });
  const sendVoiceText=async(raw)=>{
    const messageText=String(raw||"").trim();if(!messageText||voiceBusy)return;
    if(!voiceConsent.checked){vStatus.textContent="Please give consent before sending a message to Groq AI.";return;}
    const requestEpoch=voiceConsentEpoch;
    voiceBusy=true;vSend.disabled=true;vStart.disabled=true;vStatus.textContent="Thinking…";vTranscript.textContent="You: "+messageText;
    const controller=new AbortController();voiceRequestController=controller;
    try{
      const authClient=window.humanCodeAuthClient;if(!authClient)throw new Error("Please log in first.");
      const {data:{session}}=await authClient.auth.getSession();
      if(requestEpoch!==voiceConsentEpoch||!voiceConsent.checked)return;
      if(!session?.access_token)throw new Error("Your session expired. Please log in again.");
      const response=await fetch("https://ebygvxayxgugnbplqbnt.supabase.co/functions/v1/human-code-api",{
        method:"POST",headers:{"Content-Type":"application/json","apikey":"sb_publishable_kL4IdLjQMb4vkJd8bQbOuQ_3Iz0NUHo","Authorization":"Bearer "+session.access_token},
        body:JSON.stringify({action:"voice_chat",consent:true,consent_version:"2027-01-02-v1",message:messageText,history:voiceHistory}),
        signal:controller.signal
      });
      const result=await response.json();
      if(requestEpoch!==voiceConsentEpoch||!voiceConsent.checked)return;
      if(!response.ok)throw new Error(result.error||"AI Voice is temporarily unavailable.");
      const answer=String(result.reply||"");voiceHistory.push({role:"user",content:messageText},{role:"assistant",content:answer});voiceHistory=voiceHistory.slice(-8);
      vReply.textContent="THE HUMAN CODE: "+answer;vStatus.textContent=result.notice||"Reply ready.";
      if(!voiceMuted&&window.speechSynthesis&&answer){window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(answer);utterance.lang=/[؀-ۿ]/.test(answer)?"ur-PK":"en-US";window.speechSynthesis.speak(utterance);}
    }catch(error){if(error.name!=="AbortError"&&requestEpoch===voiceConsentEpoch)vStatus.textContent=error.message||"Could not send your message.";}
    finally{if(voiceRequestController===controller)voiceRequestController=null;if(requestEpoch===voiceConsentEpoch){voiceBusy=false;vSend.disabled=false;vStart.disabled=false;}}
  };
  vSend.addEventListener("click",()=>{const value=vTyped.value.trim();if(value){vTyped.value="";sendVoiceText(value);}});
  vTyped.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();vSend.click();}});
  vStart.addEventListener("click",()=>{
    if(!voiceConsent.checked){vStatus.textContent="Please give consent before using AI Voice.";return;}
    if(!SR){vStatus.textContent="Live speech recognition is not supported in this browser. You can type a message below.";return;}
    try{
      const recognitionEpoch=voiceConsentEpoch;
      recognition=new SR();recognition.lang=navigator.language||"en-US";recognition.continuous=false;recognition.interimResults=true;
      let finalText="";
      recognition.onresult=e=>{if(recognitionEpoch!==voiceConsentEpoch||!voiceConsent.checked)return;let interim="";for(let i=e.resultIndex;i<e.results.length;i++){const t=e.results[i][0].transcript;if(e.results[i].isFinal)finalText+=t;else interim+=t;}vTranscript.textContent="You: "+(finalText||interim);};
      recognition.onerror=e=>{vStatus.textContent=e.error==="not-allowed"?"Microphone permission was denied.":"Speech recognition stopped: "+e.error;vStart.disabled=false;vStop.disabled=true;};
      recognition.onend=()=>{if(recognitionEpoch!==voiceConsentEpoch||!voiceConsent.checked)return;vStart.disabled=false;vStop.disabled=true;if(finalText.trim())sendVoiceText(finalText);else if(vStatus.textContent==="Listening…")vStatus.textContent="No speech detected. Please try again or type a message.";};
      recognition.start();vStart.disabled=true;vStop.disabled=false;vStatus.textContent="Listening…";
    }catch(e){vStatus.textContent="Could not start speech recognition. Please try typing.";vStart.disabled=false;vStop.disabled=true;}
  });
  vStop.addEventListener("click",()=>{if(recognition)recognition.stop();vStatus.textContent="Finishing…";});
  window.addEventListener("beforeunload",release);
})();