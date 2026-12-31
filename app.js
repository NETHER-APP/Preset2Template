(() => {
  "use strict";
  const MAX_BYTES = 5 * 1024 * 1024, $ = id => document.getElementById(id);
  const input=$("fileInput"), drop=$("dropzone"), analyze=$("analyzeBtn");
  const knownProps=["position","scale","rotation","opacity","alpha","anchor","volume"];
  let sourceText="",sourceName="",parsed=null,raf=0,lastStamp=0,playhead=0,playing=false,loop=true;
  const assetImages=new Map(),assetUrls=new Map(),videoElements=new Map(),videoUrls=new Map();
  let audioPreview=null,audioUrl=null,audioTrackIndex=0;
  const num=(v,d=0)=>{const n=Number.parseFloat(v);return Number.isFinite(n)?n:d};
  const attr=(n,names)=>{for(const k of names){const v=n?.getAttribute?.(k);if(v!==null&&v!==undefined&&v!=="")return v;}return null;};
  const children=(n,tag)=>[...(n?.children||[])].filter(x=>!tag||x.localName===tag);
  const parseVec=(v,defaults=[0,0])=>{if(!v)return defaults;const a=String(v).split(/[ ,]+/).map(Number);return a.length>=2&&a.every(Number.isFinite)?a:defaults;};
  const hexColor=(s,fallback="#ffffff")=>{if(!s)return fallback;let v=String(s).trim();if(/^#[0-9a-f]{8}$/i.test(v)){const a=parseInt(v.slice(1,3),16)/255;return {color:"#"+v.slice(3),alpha:a};}if(/^#[0-9a-f]{6}$/i.test(v))return v;return fallback;};
  function parseAnimated(node,def){if(!node)return {base:def,keys:[]};const keys=children(node,"kf").map(k=>({t:num(k.getAttribute("t")),v:k.getAttribute("v"),e:k.getAttribute("e")||"linear"})).sort((a,b)=>a.t-b.t);return {base:attr(node,["value"])??def,keys};}
  function parseTransform(layer){const tr=children(layer,"transform")[0];return {location:parseAnimated(children(tr,"location")[0],"540,960"),scale:parseAnimated(children(tr,"scale")[0],"1,1"),rotation:parseAnimated(children(tr,"rotation")[0],"0"),opacity:parseAnimated(children(tr,"opacity")[0],"1"),anchor:parseAnimated(children(tr,"anchor")[0],"0,0")};}
  function parseScene(xml){
    const doc=new DOMParser().parseFromString(xml,"application/xml");if(doc.querySelector("parsererror"))throw Error("XML tidak valid atau file terpotong.");
    const root=doc.documentElement;if(root.localName!=="scene")throw Error("Root XML bukan <scene>. Player ini membutuhkan format project Alight Motion.");
    const width=Math.max(1,num(root.getAttribute("width"),1080)),height=Math.max(1,num(root.getAttribute("height"),1920));
    const fps=Math.max(1,num(root.getAttribute("fps"),30)),totalMs=Math.max(1,num(root.getAttribute("totalTime"),0)/1000,
      ...children(root).map(n=>num(n.getAttribute("endTime"))));
    const allowed=new Set(["shape","text","media","group","drawing","color","null","camera","embed","embedScene"]);
    function parseProperty(p){
      const keys=children(p,"kf").map(k=>({t:num(k.getAttribute("t")),v:k.getAttribute("v"),e:k.getAttribute("e")||"linear"})).sort((a,b)=>a.t-b.t);
      return {name:p.getAttribute("name")||"",type:p.getAttribute("type")||"string",value:p.getAttribute("value")??(keys.length?"":p.textContent||""),keys};
    }
    function parseLayers(scene){
      return children(scene).filter(n=>allowed.has(n.localName)).map((n,i)=>{
        const start=num(n.getAttribute("startTime")),end=num(n.getAttribute("endTime"),num(scene.getAttribute("totalTime"),totalMs)),type=n.localName;
        const fill=children(n,"fillColor")[0],grad=children(n,"gradient")[0],path=children(n,"path")[0];
        const content=children(n,"content")[0]?.textContent||"";
        const propertyNodes=children(n,"property"),propertyData=propertyNodes.map(parseProperty),props={};
        propertyData.forEach(p=>props[p.name]=p.value);
        const effects=children(n,"effect").map(e=>({id:e.getAttribute("id")||"effect",hidden:e.getAttribute("hidden")==="true",locallyApplied:e.getAttribute("locallyApplied")==="true",properties:children(e,"property").map(parseProperty)}));
        const childScene=type==="embedScene"?children(n,"scene")[0]:null;
        const embeddedScene=childScene?{title:childScene.getAttribute("title")||n.getAttribute("label")||"Embedded scene",width:Math.max(1,num(childScene.getAttribute("width"),width)),height:Math.max(1,num(childScene.getAttribute("height"),height)),fps:num(childScene.getAttribute("fps"),fps),totalMs:Math.max(1,num(childScene.getAttribute("totalTime"),1000)),compositionUnits:Math.max(1,num(childScene.getAttribute("totalTime"),1000)),layers:parseLayers(childScene)}:null;
        return {id:n.getAttribute("id")||String(i),type,label:n.getAttribute("label")||type+" "+(i+1),start,end,duration:Math.max(0,end-start),shape:n.getAttribute("s")||"",fillType:n.getAttribute("fillType")||"",fillImage:n.getAttribute("fillImage")||"",fillVideo:n.getAttribute("fillVideo")||"",outTime:num(n.getAttribute("outTime")),mediaFillMode:n.getAttribute("mediaFillMode")||"",fillColor:fill?.getAttribute("value")||"",gradient:grad?{type:grad.getAttribute("type"),startColor:grad.getAttribute("startColor"),endColor:grad.getAttribute("endColor"),start:grad.getAttribute("start"),end:grad.getAttribute("end")}:null,text:content,font:n.getAttribute("font")||"sans-serif",fontSize:num(n.getAttribute("size"),48),align:n.getAttribute("align")||"center",path:path?.getAttribute("d")||"",props,propertyData,transform:parseTransform(n),effects,embeddedScene,blending:n.getAttribute("blending")||"normal",speed:num(n.getAttribute("speed"),1)};
      });
    }
    const layers=parseLayers(root);
    const media=children(root,"media").map(m=>({uri:m.getAttribute("uri")||"",filename:m.getAttribute("filename")||m.getAttribute("title")||"",type:m.getAttribute("type")||"unknown",width:num(m.getAttribute("width")),height:num(m.getAttribute("height")),duration:num(m.getAttribute("duration"))}));
    const embeddedScenes=layers.filter(l=>l.type==="embedScene"&&l.embeddedScene).map(l=>({id:l.id,label:l.label,start:l.start,end:l.end,blending:l.blending,...l.embeddedScene}));
    const audioTracks=children(root,"audio").map(a=>({id:a.getAttribute("id")||"",src:a.getAttribute("src")||"",start:num(a.getAttribute("startTime")),end:num(a.getAttribute("endTime"),num(root.getAttribute("totalTime"),totalMs)),inTime:num(a.getAttribute("inTime")),outTime:num(a.getAttribute("outTime")),mediaFillMode:a.getAttribute("mediaFillMode")||"fill",gain:children(a,"gain")[0]?{keys:children(children(a,"gain")[0],"kf").map(k=>({t:num(k.getAttribute("t")),v:k.getAttribute("v"),e:k.getAttribute("e")||"linear"})).sort((x,y)=>x.t-y.t),base:children(a,"gain")[0].getAttribute("value")||"1"}:null})));
    const bookmarks=children(root,"bookmark").map(b=>num(b.getAttribute("t")));
    const all=[...doc.getElementsByTagName("*")],keyframes=all.filter(n=>n.localName==="kf");
    const effectNodes=all.filter(n=>n.localName==="effect"),effectNames=effectNodes.map(n=>n.getAttribute("id")||"unknown");
    const countNested=list=>list.reduce((sum,l)=>sum+(l.embeddedScene?l.embeddedScene.layers.length+countNested(l.embeddedScene.layers):0),0);
    const nestedLayers=countNested(layers);
    const uniqueEffects=[...new Set(effectNames)];
    return {projectName:root.getAttribute("title")||sourceName.replace(/\.xml$/i,""),width,height,fps,totalMs,compositionUnits:num(root.getAttribute("totalTime"),totalMs),layers,media,embeddedScenes,nestedLayers,audioTracks,bookmarks,keyframes:keyframes.length,effectNames,uniqueEffects,elementCount:all.length,background:hexColor(root.getAttribute("bgcolor")||"#FF000000")};
  }
  function showError(m){$("errorBox").textContent=m;$("errorBox").classList.remove("hidden");}
  function clearError(){$("errorBox").classList.add("hidden");$("errorBox").textContent="";}
  function clearMediaAssets(){for(const url of assetUrls.values())URL.revokeObjectURL(url);for(const url of videoUrls.values())URL.revokeObjectURL(url);videoUrls.clear();videoElements.clear();assetUrls.clear();assetImages.clear();if(audioPreview){audioPreview.pause();audioPreview.removeAttribute("src");audioPreview.load();audioPreview=null;}if(audioUrl){URL.revokeObjectURL(audioUrl);audioUrl=null;}$("mediaAssets")?.replaceChildren();}
  function loadFile(file){clearError();if(!file)return;if(!/\.xml$/i.test(file.name)&&!["text/xml","application/xml"].includes(file.type))return showError("Pilih file XML Alight Motion.");if(file.size>MAX_BYTES)return showError("Ukuran file melewati batas 5 MB.");if(!file.size)return showError("File kosong.");clearMediaAssets();const r=new FileReader();r.onload=()=>{sourceText=String(r.result||"");sourceName=file.name;parsed=null;$("fileName").textContent=file.name;$("fileSize").textContent=(file.size/1024).toFixed(1)+" KB";$("fileRow").classList.remove("hidden");$("dropTitle").textContent="File siap dianalisis";$("dropHint").textContent="Tekan Analyze untuk membuka XML Player";analyze.classList.remove("is-disabled");analyze.setAttribute("aria-disabled","false");$("results").classList.add("hidden");$("playerSection").classList.add("hidden");};r.onerror=()=>showError("Gagal membaca file.");r.readAsText(file);}
  input.addEventListener("click",clearError);
  input.addEventListener("change",()=>{
    const file=input.files && input.files.length ? input.files[0] : null;
    if(!file){showError("File belum diterima browser. Coba pilih ulang.");return;}
    loadFile(file);
    input.value="";
  });
  $("removeFile").addEventListener("click",()=>{stopPlayback();clearMediaAssets();input.value="";sourceText="";sourceName="";parsed=null;analyze.classList.add("is-disabled");analyze.setAttribute("aria-disabled","true");$("fileRow").classList.add("hidden");$("dropTitle").textContent="Drop XML file here";$("dropHint").textContent="atau tap untuk pilih file dari perangkat";$("results").classList.add("hidden");$("playerSection").classList.add("hidden");clearError();});
  ["dragenter","dragover"].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add("dragover");}));["dragleave","drop"].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.remove("dragover");}));drop.addEventListener("drop",e=>loadFile(e.dataTransfer.files[0]));
  function cubicBezier(x1,y1,x2,y2,x){let lo=0,hi=1,t=x;for(let i=0;i<8;i++){const mt=1-t,xx=3*mt*mt*t*x1+3*mt*t*t*x2+t*t*t;if(xx<x)lo=t;else hi=t;t=(lo+hi)/2;}const mt=1-t;return 3*mt*mt*t*y1+3*mt*t*t*y2+t*t*t;}
  function valueAt(anim,localT){if(!anim.keys.length)return anim.base;const keys=anim.keys;if(localT<=keys[0].t)return keys[0].v;if(localT>=keys[keys.length-1].t)return keys[keys.length-1].v;let a=keys[0],b=keys[1];for(let i=0;i<keys.length-1;i++){if(localT>=keys[i].t&&localT<=keys[i+1].t){a=keys[i];b=keys[i+1];break;}}let p=(localT-a.t)/Math.max(.000001,b.t-a.t);const m=(a.e||"").match(/cubicBezier\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/);if(m)p=cubicBezier(...m.slice(1).map(Number),p);const av=parseVec(a.v,[num(a.v)]),bv=parseVec(b.v,[num(b.v)]);return av.map((v,i)=>v+( (bv[i]??v)-v)*p).join(",");}
  function prop(layer,name,t,defaults){const a=layer.transform[name],raw=valueAt(a,t);return parseVec(raw,defaults);}
  function colorFor(layer){const c=hexColor(layer.fillColor,"#ffffff");return typeof c==="object"?c.color:c;}
  function colorAlpha(layer){const c=hexColor(layer.fillColor,"#ffffff");return typeof c==="object"?c.alpha:1;}
  function blendMode(mode){const key=String(mode||"normal").toLowerCase().replace(/[ _-]/g,"");const map={normal:"source-over",screen:"screen",multiply:"multiply",overlay:"overlay",darken:"darken",lighten:"lighten",add:"lighter",linearadd:"lighter",colordodge:"color-dodge",colorburn:"color-burn",softlight:"soft-light",hardlight:"hard-light",difference:"difference",exclusion:"exclusion"};return map[key]||"source-over";}
  function cssColor(value,fallback="#ffffff"){const c=hexColor(value,fallback);if(typeof c==="object"){const n=parseInt(c.color.slice(1),16);return "rgba("+((n>>16)&255)+","+((n>>8)&255)+","+(n&255)+","+c.alpha+")";}return c;}
  function paintFor(layer,ctx){
    if(!layer.gradient)return colorFor(layer);
    const size=parseVec(layer.props.size,[100,100]),a=parseVec(layer.gradient.start,[0,0]),b=parseVec(layer.gradient.end,[1,1]);
    const x1=(a[0]>.0&&a[0]<=1?a[0]*size[0]-size[0]/2:a[0]),y1=(a[1]>.0&&a[1]<=1?a[1]*size[1]-size[1]/2:a[1]);
    const x2=(b[0]>.0&&b[0]<=1?b[0]*size[0]-size[0]/2:b[0]),y2=(b[1]>.0&&b[1]<=1?b[1]*size[1]-size[1]/2:b[1]);
    let g;if(String(layer.gradient.type).toLowerCase()==="radial"){const r=Math.max(1,Math.hypot(x2-x1,y2-y1));g=ctx.createRadialGradient(x1,y1,0,x1,y1,r);}else g=ctx.createLinearGradient(x1,y1,x2,y2);
    g.addColorStop(0,cssColor(layer.gradient.startColor));g.addColorStop(1,cssColor(layer.gradient.endColor));return g;
  }
  function drawLayer(ctx,l,time,scene){if(time<l.start||time>l.end||l.type==="media"||l.type==="drawing"||l.type==="camera"||l.type==="null"||l.type==="embed")return;const local=(time-l.start)/Math.max(1,l.duration);const loc=prop(l,"location",local,[scene.width/2,scene.height/2]),scale=prop(l,"scale",local,[1,1]),rot=prop(l,"rotation",local,[0])[0],opacity=prop(l,"opacity",local,[1])[0];ctx.save();ctx.globalCompositeOperation=blendMode(l.blending);ctx.globalAlpha=Math.max(0,Math.min(1,opacity))*colorAlpha(l);ctx.translate(loc[0],loc[1]);ctx.rotate(rot*Math.PI/180);ctx.scale(scale[0],scale[1]);ctx.fillStyle=paintFor(l,ctx);
    if(l.type==="embedScene"&&l.embeddedScene){
      const child=l.embeddedScene,ratio=Math.max(0,Math.min(1,(time-l.start)/Math.max(1,l.duration))),childTime=ratio*child.totalMs;
      ctx.save();ctx.scale(scene.width/child.width,scene.height/child.height);
      child.layers.forEach(nested=>drawLayer(ctx,nested,childTime,child));ctx.restore();
    }
    else if(l.type==="text"){ctx.fillStyle=paintFor(l,ctx);ctx.textAlign=["left","right","center"].includes(l.align)?l.align:"center";ctx.textBaseline="middle";ctx.font=Math.max(1,l.fontSize)+"px "+(l.font.includes("name=")?(new URLSearchParams(l.font.split("?")[1]).get("name")||"sans-serif"):l.font);const maxW=num(l.props.wrapWidth,scene.width*.9);const words=l.text.split(/\s+/);let lines=[],line="";for(const w of words){const test=line?line+" "+w:w;if(ctx.measureText(test).width>maxW&&line){lines.push(line);line=w;}else line=test;}if(line)lines.push(line);const lh=l.fontSize*1.2;lines.forEach((s,i)=>ctx.fillText(s,0,(i-(lines.length-1)/2)*lh));}
    else if(l.type==="color"){ctx.fillStyle=paintFor(l,ctx);ctx.fillRect(-scene.width/2,-scene.height/2,scene.width,scene.height);}
    else if(l.type==="shape"&&l.fillVideo){
      const video=videoElements.get(l.fillVideo),sz=parseVec(l.props.size,[video?.videoWidth||100,video?.videoHeight||100]),w=Math.max(1,sz[0]),h=Math.max(1,sz[1]);
      const position=(time/Math.max(1,scene.totalMs))*(scene.compositionUnits||scene.totalMs),inside=position>=l.start&&position<=l.end,progress=Math.max(0,Math.min(1,(position-l.start)/Math.max(1,l.duration)));
      if(video){const target=progress*(l.outTime>0?l.outTime/1000:(Number.isFinite(video.duration)?video.duration:0));if(Number.isFinite(video.duration)&&video.duration>0&&Math.abs(video.currentTime-target)>.2)video.currentTime=Math.min(video.duration,Math.max(0,target));if(playing&&inside&&video.paused)video.play().catch(()=>{});if((!playing||!inside)&&!video.paused)video.pause();if(video.readyState>=2)ctx.drawImage(video,-w/2,-h/2,w,h);}
    }
    else if(l.type==="shape"&&l.fillType==="media"){
      const img=assetImages.get(l.fillImage),sz=parseVec(l.props.size,[img?.naturalWidth||100,img?.naturalHeight||100]),w=Math.max(1,sz[0]),h=Math.max(1,sz[1]);
      if(img?.complete&&img.naturalWidth){if(l.mediaFillMode==="fill"){const cover=Math.max(w/img.naturalWidth,h/img.naturalHeight),sw=w/cover,sh=h/cover,sx=(img.naturalWidth-sw)/2,sy=(img.naturalHeight-sh)/2;ctx.drawImage(img,sx,sy,sw,sh,-w/2,-h/2,w,h);}else ctx.drawImage(img,-w/2,-h/2,w,h);}
    }
    else if(l.type==="shape"){const shape=l.shape.toLowerCase();if(l.path){try{ctx.fill(new Path2D(l.path));}catch{}}else if(shape.includes("circle")||shape.includes("oval")){const sz=parseVec(l.props.size,[100,100]),rx=num(l.props.radius||l.props.outerRadius,sz[0]/2),ry=num(l.props.radius||l.props.outerRadius,sz[1]/2);ctx.beginPath();ctx.ellipse(0,0,Math.max(1,rx),Math.max(1,ry),0,0,Math.PI*2);ctx.fill();}else if(shape.includes("star")){const points=Math.max(3,Math.min(40,Math.round(num(l.props.pointCount,5)))),outer=num(l.props.outerRadius,100),inner=num(l.props.innerRadius,outer*.5);ctx.beginPath();for(let i=0;i<points*2;i++){const a=-Math.PI/2+i*Math.PI/points,r=i%2?inner:outer,x=Math.cos(a)*r,y=Math.sin(a)*r;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.closePath();ctx.fill();}else{const sz=parseVec(l.props.size,[100,100]),w=num(l.props.width||l.props.rectWidth,sz[0]),h=num(l.props.height||l.props.rectHeight,sz[1]);const radius=Math.max(0,num(l.props.cornerRadius,0));if(shape.includes("roundrect")&&typeof ctx.roundRect==="function"){ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,Math.min(radius,Math.min(w,h)/2));ctx.fill();}else ctx.fillRect(-w/2,-h/2,w,h);}}
    ctx.restore();}
  function render(time){if(!parsed)return;const canvas=$("previewCanvas"),ctx=canvas.getContext("2d");if(!ctx)return;const dpr=Math.min(2,window.devicePixelRatio||1);if(canvas.width!==Math.round(parsed.width*dpr)||canvas.height!==Math.round(parsed.height*dpr)){canvas.width=Math.round(parsed.width*dpr);canvas.height=Math.round(parsed.height*dpr);}ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,parsed.width,parsed.height);ctx.fillStyle=typeof parsed.background==="object"?parsed.background.color:parsed.background;ctx.fillRect(0,0,parsed.width,parsed.height);parsed.layers.forEach(l=>drawLayer(ctx,l,time,parsed));}
  function fmt(ms){const s=Math.max(0,ms)/1000;return String(Math.floor(s/60)).padStart(2,"0")+":"+String(Math.floor(s%60)).padStart(2,"0")+"."+String(Math.floor((s%1)*100)).padStart(2,"0");}
  function syncAudio(){
    if(!audioPreview||!parsed||!parsed.audioTracks?.length)return;
    const track=parsed.audioTracks[audioTrackIndex];if(!track)return;
    const position=(playhead/Math.max(1,parsed.totalMs))*parsed.compositionUnits;
    const span=Math.max(1,track.end-track.start),inside=position>=track.start&&position<=track.end;
    const progress=Math.max(0,Math.min(1,(position-track.start)/span));
    const inSeconds=track.inTime/1000,outSeconds=track.outTime>0?track.outTime/1000:(Number.isFinite(audioPreview.duration)?audioPreview.duration:0);
    const sourceSpan=Math.max(0,outSeconds-inSeconds),target=inSeconds+progress*sourceSpan;
    if(Number.isFinite(audioPreview.duration)&&audioPreview.duration>0&&Math.abs(audioPreview.currentTime-target)>.22)audioPreview.currentTime=Math.min(audioPreview.duration,Math.max(0,target));
    const raw=track.gain?valueAt(track.gain,progress):1;audioPreview.volume=Math.max(0,Math.min(1,num(raw,1)));
    if(playing&&inside&&audioPreview.paused)audioPreview.play().catch(()=>{});
    if((!playing||!inside)&&!audioPreview.paused)audioPreview.pause();
  }
  function updatePlayer(){if(!parsed)return;render(playhead);syncAudio();$("timeline").value=String(parsed.totalMs?playhead/parsed.totalMs*1000:0);$("timeLabel").textContent=fmt(playhead)+" / "+fmt(parsed.totalMs);$("playerStatus").textContent=playing?"PLAYING":"PAUSED";}
  function frame(stamp){if(!playing)return;if(!lastStamp)lastStamp=stamp;const fps=Math.max(1,num($("previewFps").value,30)),step=1000/fps;if(stamp-lastStamp>=step){playhead+=Math.min(100,stamp-lastStamp);lastStamp=stamp;if(playhead>=parsed.totalMs){if(loop)playhead=0;else{playhead=parsed.totalMs;stopPlayback();}}updatePlayer();}raf=requestAnimationFrame(frame);}
  function startPlayback(){if(!parsed||playing)return;playing=true;lastStamp=0;syncAudio();$("playBtn").textContent="Ⅱ";$("playBtn").setAttribute("aria-label","Pause");$("playerStatus").textContent="PLAYING";raf=requestAnimationFrame(frame);}
  function stopPlayback(){playing=false;if(audioPreview)audioPreview.pause();cancelAnimationFrame(raf);$("playBtn").textContent="▶";$("playBtn").setAttribute("aria-label","Play");if(parsed)$("playerStatus").textContent="PAUSED";}
  $("playBtn").addEventListener("click",()=>playing?stopPlayback():startPlayback());$("restartBtn").addEventListener("click",()=>{playhead=0;updatePlayer();});$("loopBtn").addEventListener("click",()=>{loop=!loop;$("loopBtn").setAttribute("aria-pressed",String(loop));});$("timeline").addEventListener("input",e=>{playhead=parsed.totalMs*num(e.target.value)/1000;updatePlayer();});$("previewFps").addEventListener("change",()=>{lastStamp=0;});
  function renderMediaAssets(data){
    const panel=$("mediaAssets");panel.replaceChildren();
    const refs=[...new Map(data.media.filter(m=>m.type.startsWith("image/")&&m.uri).map(m=>[m.uri,m])).values()];
    const videos=data.media.filter(m=>m.type.startsWith("video/"));
    if(!refs.length&&!videos.length&&!data.audioTracks?.length)return;
    if(data.audioTracks?.length){
      const audioBox=document.createElement("div");audioBox.className="audio-asset";
      const title=document.createElement("h3");title.textContent="Audio track";audioBox.appendChild(title);
      const meta=document.createElement("p");meta.className="audio-meta";meta.textContent=data.audioTracks.length+" track · "+data.audioTracks.map((t,i)=>"Track "+(i+1)+" · "+(t.src.split("/").pop()||t.src)).join(" / ");audioBox.appendChild(meta);
      const picker=document.createElement("input");picker.type="file";picker.accept="audio/*,video/mp4,video/webm";picker.setAttribute("aria-label","Pilih file audio untuk preset");
      const state=document.createElement("span");state.className="media-asset-state";state.textContent="Audio belum dipasangkan";
      picker.addEventListener("change",()=>{const file=picker.files?.[0];if(!file)return;if(audioPreview)audioPreview.pause();if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl=URL.createObjectURL(file);audioPreview=new Audio();audioPreview.preload="auto";audioPreview.src=audioUrl;audioPreview.addEventListener("loadedmetadata",()=>{state.textContent="Siap · "+file.name;state.classList.add("ready");syncAudio();});audioPreview.addEventListener("error",()=>{state.textContent="Format audio tidak didukung";state.classList.remove("ready");});});
      audioBox.append(picker,state);panel.appendChild(audioBox);
    }
    const heading=document.createElement("h3");heading.textContent="Media assets";panel.appendChild(heading);
    const list=document.createElement("div");list.className="media-asset-list";panel.appendChild(list);
    refs.forEach((m,i)=>{
      const row=document.createElement("div");row.className="media-asset-row";
      const info=document.createElement("div");info.className="media-asset-info";
      const name=document.createElement("strong");name.textContent=m.filename||("Image asset "+(i+1));
      const detail=document.createElement("span");detail.textContent=(m.width&&m.height?m.width+" × "+m.height+" · ":"")+m.type+" · "+m.uri.slice(0,48);
      info.append(name,detail);
      const state=document.createElement("span");state.className="media-asset-state";state.textContent="Belum dipasangkan";
      const picker=document.createElement("input");picker.type="file";picker.accept="image/*";picker.setAttribute("aria-label","Pilih file untuk "+name.textContent);
      picker.addEventListener("change",()=>{
        const file=picker.files?.[0];if(!file)return;
        const old=assetUrls.get(m.uri);if(old)URL.revokeObjectURL(old);
        const url=URL.createObjectURL(file),img=new Image();assetUrls.set(m.uri,url);assetImages.set(m.uri,img);
        img.onload=()=>{state.textContent="Terpasang · "+file.name;state.classList.add("ready");updatePlayer();};
        img.onerror=()=>{state.textContent="Gagal membaca gambar";state.classList.remove("ready");};
        img.src=url;
      });
      row.append(info,picker,state);list.appendChild(row);
    });
    videos.forEach((m,i)=>{
      const row=document.createElement("div");row.className="media-asset-row";
      const info=document.createElement("div");info.className="media-asset-info";
      const name=document.createElement("strong");name.textContent=m.filename||("Video asset "+(i+1));
      const detail=document.createElement("span");detail.textContent=(m.width&&m.height?m.width+" × "+m.height+" · ":"")+m.type+" · "+m.uri.slice(0,48);
      info.append(name,detail);
      const state=document.createElement("span");state.className="media-asset-state";state.textContent="Belum dipasangkan";
      const picker=document.createElement("input");picker.type="file";picker.accept="video/*";picker.setAttribute("aria-label","Pilih video untuk "+name.textContent);
      picker.addEventListener("change",()=>{const file=picker.files?.[0];if(!file)return;const old=videoUrls.get(m.uri);if(old)URL.revokeObjectURL(old);const url=URL.createObjectURL(file),video=document.createElement("video");video.muted=true;video.playsInline=true;video.preload="auto";videoUrls.set(m.uri,url);videoElements.set(m.uri,video);video.addEventListener("loadedmetadata",()=>{state.textContent="Terpasang · "+file.name;state.classList.add("ready");updatePlayer();});video.addEventListener("error",()=>{state.textContent="Format video tidak didukung";state.classList.remove("ready");});video.src=url;video.load();});
      row.append(info,picker,state);list.appendChild(row);
    });
  }
  function openPlayer(data){$("playerSection").classList.remove("hidden");const stage=$("playerStage");stage.style.aspectRatio=data.width+"/"+data.height;stage.style.maxWidth="min(100%, "+Math.min(420,560*data.width/data.height)+"px)";$("canvasLabel").textContent=data.width+" × "+data.height;$("playerLayerCount").textContent=data.layers.length;$("layerList").innerHTML=data.layers.map(l=>'<div class="layer-row"><i class="layer-dot"></i><strong>'+l.label.replace(/[<>]/g,"")+'</strong><span>'+l.type+'</span></div>').join("")||'<div class="layer-row">No renderable layers detected</div>';$("playerEmpty").classList.toggle("hidden",data.layers.some(l=>["shape","text","color"].includes(l.type)));$("previewFps").value=String([15,24,30,60].includes(data.fps)?data.fps:30);playhead=0;updatePlayer();}
  analyze.addEventListener("click",()=>{clearError();if(!sourceText){showError("Pilih file XML terlebih dahulu.");return;}try{parsed=parseScene(sourceText);$("layerCount").textContent=parsed.layers.length;$("keyCount").textContent=parsed.keyframes;$("effectCount").textContent=parsed.effectNames.length;const structure=[["Project",parsed.projectName],["Canvas",parsed.width+" × "+parsed.height],["Aspect ratio",(parsed.width/parsed.height).toFixed(3)],["Frame rate",parsed.fps+" fps"],["Duration",fmt(parsed.totalMs)],["Top-level layers",parsed.layers.length],["Nested layers",parsed.nestedLayers],["Media references",parsed.media.length],["Embedded scenes",parsed.embeddedScenes.length],["Audio tracks",parsed.audioTracks.length],["Bookmarks",parsed.bookmarks.length],["Effect instances",parsed.effectNames.length],["Unique effect types",parsed.uniqueEffects.length],["XML elements",parsed.elementCount]];$("structureList").innerHTML=structure.map(([k,v])=>'<div class="report-item"><span>'+String(k).replace(/[<>]/g,"")+'</span><span>'+String(v).replace(/[<>]/g,"")+'</span></div>').join("");const notes=[];notes.push(parsed.layers.length+" top-level layer dan "+parsed.nestedLayers+" nested layer dibaca. Embedded scene sekarang ikut dikomposisikan di preview secara eksperimental.");notes.push(parsed.keyframes+" keyframe terdeteksi, termasuk keyframe di dalam effect dan embedded scene. Transform dasar linear/cubicBezier diputar secara eksperimental.");notes.push(parsed.effectNames.length?parsed.effectNames.length+" effect instances ("+parsed.uniqueEffects.length+" tipe unik) terdeteksi. Properti, tipe data, nilai, keyframe, dan status hidden dipertahankan dalam data parser; efek proprietary belum dirender.":"Tidak ada efek yang terdeteksi.");notes.push(parsed.media.length+" referensi media ditemukan; "+parsed.audioTracks.length+" audio track dan "+parsed.bookmarks.length+" bookmark terbaca. Audio kini bisa dipasangkan manual dan mengikuti playback preview.");notes.push("Gambar dapat dipasangkan manual. Audio preview tersedia setelah file sumber dipilih; video dapat dipasangkan manual untuk preview. Efek proprietary, transisi, dan blending masih perlu dukungan renderer.");$("notesList").innerHTML=notes.map(n=>'<div class="note">'+n.replace(/[<>]/g,"")+'</div>').join("");$("statusLabel").textContent="ANALYZED";$("results").classList.remove("hidden");openPlayer(parsed);renderMediaAssets(parsed);$("playerSection").scrollIntoView({behavior:"smooth",block:"start"});}catch(e){showError(e.message||"Gagal membaca XML.");}});
  function serializeLayer(l){return {id:l.id,type:l.type,label:l.label,start:l.start,end:l.end,shape:l.shape,fillType:l.fillType,fillColor:l.fillColor,props:l.props,propertyData:l.propertyData,effects:l.effects,transform:l.transform,embeddedScene:l.embeddedScene?{title:l.embeddedScene.title,width:l.embeddedScene.width,height:l.embeddedScene.height,fps:l.embeddedScene.fps,totalMs:l.embeddedScene.totalMs,layers:l.embeddedScene.layers.map(serializeLayer)}:null};}
  function makeDraft(data){const durationUs=Math.max(1,Math.round(data.totalMs*1000));return {draft_version:"0.1.0-experimental",disclaimer:"Unofficial experimental interchange JSON. Not verified as an importable CapCut Android draft.",id:"p2t_"+Date.now(),name:data.projectName,duration:durationUs,fps:data.fps,canvas_config:{width:data.width,height:data.height,ratio:data.width/data.height},tracks:data.layers.map((l,i)=>({id:"p2t_track_"+i,type:"video",segments:[{id:"p2t_segment_"+i,material_id:"",target_timerange:{start:Math.round(l.start*1000),duration:Math.round(l.duration*1000)},source_timerange:{start:0,duration:Math.round(l.duration*1000)},extra_material_refs:[],render_index:i,p2t_source:{name:l.label,type:l.type,properties:l.props||{},effects:l.effects||[],embedded_scene:l.embeddedScene?{title:l.embeddedScene.title,width:l.embeddedScene.width,height:l.embeddedScene.height,layers:l.embeddedScene.layers.map(serializeLayer)}:null}}]})),materials:{videos:[],audios:[],texts:[],effects:[]},source:{application:"Alight Motion XML",file:sourceName,detected_keyframes:data.keyframes,detected_effects:data.effectNames,media:data.media,audio:data.audioTracks,bookmarks:data.bookmarks,embedded_scenes:data.embeddedScenes.map(e=>({id:e.id,title:e.title,width:e.width,height:e.height,fps:e.fps,layers:e.layers.length})),layer_tree:data.layers.map(serializeLayer)},conversion:{notes:"Experimental structure only. Verify in CapCut Android before relying on this file."}};}
  $("exportBtn").addEventListener("click",()=>{if(!parsed)return;const blob=new Blob([JSON.stringify(makeDraft(parsed),null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=sourceName.replace(/\.xml$/i,"")+".capcut-experimental.json";document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);});
})();