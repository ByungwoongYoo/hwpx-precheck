module.exports = function createChecker(parser, showCellText){
"use strict";
const HU_PER_MM = 7200/25.4;
/* ---------- ZIP (read only) ---------- */
function u16(d,o){return d[o]|(d[o+1]<<8)}
function u32(d,o){return (d[o]|(d[o+1]<<8)|(d[o+2]<<16)|(d[o+3]<<24))>>>0}
async function inflateRaw(bytes){
  if(typeof DecompressionStream==="undefined") throw new Error("이 브라우저는 압축 해제를 지원하지 않습니다. 최신 크롬·엣지·사파리·파이어폭스에서 열어 주세요.");
  const ds = new DecompressionStream("deflate-raw");
  const out = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
async function readZip(buf){
  const d = new Uint8Array(buf);
  let eocd=-1;
  for(let i=d.length-22;i>=Math.max(0,d.length-65557);i--){ if(u32(d,i)===0x06054b50){eocd=i;break;} }
  if(eocd<0) throw new Error("ZIP 구조를 찾지 못했습니다. HWPX 파일이 맞는지 확인해 주세요.");
  const n=u16(d,eocd+10), cdOff=u32(d,eocd+16);
  const entries=new Map(); let p=cdOff;
  const dec=new TextDecoder("utf-8");
  for(let k=0;k<n;k++){
    if(u32(d,p)!==0x02014b50) throw new Error("ZIP 목록이 손상되어 있습니다.");
    const method=u16(d,p+10), csize=u32(d,p+20), nlen=u16(d,p+28), elen=u16(d,p+30), clen=u16(d,p+32), loff=u32(d,p+42);
    const name=dec.decode(d.subarray(p+46,p+46+nlen));
    entries.set(name,{method,csize,loff});
    p+=46+nlen+elen+clen;
  }
  return {
    names:[...entries.keys()],
    has:n=>entries.has(n),
    async text(name){
      const e=entries.get(name); if(!e) return null;
      const lo=e.loff; if(u32(d,lo)!==0x04034b50) throw new Error(name+" 위치가 손상되어 있습니다.");
      const start=lo+30+u16(d,lo+26)+u16(d,lo+28);
      const raw=d.subarray(start,start+e.csize);
      let bytes;
      if(e.method===0) bytes=raw; else if(e.method===8) bytes=await inflateRaw(raw); else throw new Error(name+": 지원하지 않는 압축 방식("+e.method+")");
      return dec.decode(bytes);
    }
  };
}

/* ---------- XML helpers ---------- */
function parseXml(t,name){
  const doc=parser.parseFromString(t,"application/xml");
  if(doc.getElementsByTagName("parsererror").length) throw new Error(name+" XML을 읽지 못했습니다.");
  return doc;
}
const kids=(el,ln)=>[...el.children].filter(c=>c.localName===ln);
const kid=(el,ln)=>[...el.children].find(c=>c.localName===ln)||null;
const all=(el,ln)=>[...el.getElementsByTagNameNS("*",ln)];
const num=(v,def)=>{let x=parseFloat(v);if(!isFinite(x))return def;if(x>=2147483648&&x<4294967296)x-=4294967296;return x;};
const mm=hu=>hu/HU_PER_MM;

/* ---------- header styles ---------- */
function readStyles(hdoc){
  const char={}, para={};
  for(const c of all(hdoc,"charPr")){
    const ratio=kid(c,"ratio"), sp=kid(c,"spacing");
    char[c.getAttribute("id")]={h:num(c.getAttribute("height"),1000), ratio:num(ratio&&ratio.getAttribute("hangul"),100), spacing:num(sp&&sp.getAttribute("hangul"),0)};
  }
  for(const pp of all(hdoc,"paraPr")){
    const pick=ln=>{const xs=all(pp,ln);return xs.find(x=>x.parentElement&&x.parentElement.localName==="default")||xs[0]||null;};
    const ls=pick("lineSpacing"), mg=pick("margin");
    const mv=ln=>{const e=mg?kid(mg,ln):null;return e?num(e.getAttribute("value"),0):0;};
    para[pp.getAttribute("id")]={type:ls?ls.getAttribute("type"):"PERCENT", value:ls?num(ls.getAttribute("value"),160):160,
      left:mv("left"), right:mv("right"), intent:mv("intent"), prev:Math.max(0,mv("prev")), next:Math.max(0,mv("next"))};
  }
  let secCnt=null; const head=hdoc.documentElement; if(head&&head.hasAttribute("secCnt")) secCnt=parseInt(head.getAttribute("secCnt"),10);
  return {char,para,secCnt};
}

/* ---------- height estimate ---------- */
function charW(ch,em){
  const c=ch.codePointAt(0);
  if(ch===" ") return em*0.3;
  if((c>=0xAC00&&c<=0xD7A3)||(c>=0x3130&&c<=0x318F)||(c>=0x4E00&&c<=0x9FFF)||(c>=0x3000&&c<=0x303F)||(c>=0xFF00&&c<=0xFFEF)) return em;
  if(c<0x80) return em*0.55;
  return em*0.9;
}
function paraHeight(p,width,st){
  const pr=st.para[p.getAttribute("paraPrIDRef")]||{type:"PERCENT",value:160,left:0,right:0,intent:0,prev:0,next:0};
  const base=width-pr.left-pr.right;
  const firstW=Math.max(1,base-Math.max(pr.intent,0)), restW=Math.max(1,base-Math.max(-pr.intent,0));
  let lines=1, cur=0, maxEm=0, nested=0, w=firstW;
  for(const run of kids(p,"run")){
    const cp=st.char[run.getAttribute("charPrIDRef")]||{h:1000,ratio:100,spacing:0};
    const em=cp.h; maxEm=Math.max(maxEm,em);
    for(const ch of run.children){
      if(ch.localName==="t"){
        const txt=ch.textContent||"";
        for(const g of txt){
          if(g==="\n"){lines++;cur=0;w=restW;continue;}
          const cw=charW(g,em)*(cp.ratio/100)+em*(cp.spacing/100);
          cur+=cw; if(cur>w&&width>0){lines++;cur=cw;w=restW;}
        }
      } else if(ch.localName==="tbl"){
        nested+=tableInfo(ch,st).height;
      }
    }
  }
  if(!maxEm) maxEm=1000;
  const lh = pr.type==="PERCENT" ? maxEm*pr.value/100 : (pr.type==="FIXED"||pr.type==="AT_LEAST") ? Math.max(pr.value,maxEm) : maxEm*1.6+pr.value;
  return lines*lh+nested+pr.prev+pr.next;
}
function tableInfo(tbl,st){
  const pos=kid(tbl,"pos");
  const treatAsChar=pos?pos.getAttribute("treatAsChar")==="1":false;
  const pageBreak=tbl.getAttribute("pageBreak")||"";
  const inM=kid(tbl,"inMargin");
  const defM={l:num(inM&&inM.getAttribute("left"),510),r:num(inM&&inM.getAttribute("right"),510),t:num(inM&&inM.getAttribute("top"),141),b:num(inM&&inM.getAttribute("bottom"),141)};
  const rowH={}; let firstText="";
  for(const tr of kids(tbl,"tr")){
    for(const tc of kids(tr,"tc")){
      const addr=kid(tc,"cellAddr"), span=kid(tc,"cellSpan"), sz=kid(tc,"cellSz"), cm=kid(tc,"cellMargin");
      const r=num(addr&&addr.getAttribute("rowAddr"),0), rs=Math.max(1,num(span&&span.getAttribute("rowSpan"),1));
      const useOwn=tc.getAttribute("hasMargin")==="1"&&cm;
      const m=useOwn?{l:num(cm.getAttribute("left"),0),r:num(cm.getAttribute("right"),0),t:num(cm.getAttribute("top"),0),b:num(cm.getAttribute("bottom"),0)}:defM;
      const w=num(sz&&sz.getAttribute("width"),0)-m.l-m.r;
      const sub=kid(tc,"subList");
      let ch=0;
      if(sub){ for(const p of kids(sub,"p")){ ch+=paraHeight(p,w,st); if(!firstText){ const t=all(p,"t").map(x=>x.textContent).join("").trim(); if(t) firstText=t; } } }
      const need=Math.max(0,num(sz&&sz.getAttribute("height"),0), ch+Math.max(0,m.t)+Math.max(0,m.b));
      const per=need/rs;
      for(let k=0;k<rs;k++) rowH[r+k]=Math.max(rowH[r+k]||0,per);
    }
  }
  const rows=Object.values(rowH);
  const height=rows.reduce((a,b)=>a+b,0);
  return {treatAsChar,pageBreak,height,maxRow:rows.length?Math.max(...rows):0,rowCount:rows.length,firstText};
}
function bodyHeight(sdoc){
  const pp=all(sdoc,"pagePr")[0]; if(!pp) return null;
  let w=num(pp.getAttribute("width"),59528), h=num(pp.getAttribute("height"),84186);
  if(pp.getAttribute("landscape")==="NARROWLY") [w,h]=[h,w];
  const m=kid(pp,"margin");
  const g=a=>num(m&&m.getAttribute(a),0);
  return h-g("top")-g("bottom")-g("header")-g("footer");
}

/* ---------- checks ---------- */
async function checkFile(file){
  const buf=await file.arrayBuffer();
  const head=new Uint8Array(buf.slice(0,8));
  if(head[0]===0xD0&&head[1]===0xCF&&head[2]===0x11&&head[3]===0xE0) return {name:file.name,error:"옛 HWP 형식입니다. 한글에서 ‘다른 이름으로 저장 → HWPX’로 저장한 뒤 다시 올려 주세요."};
  if(!(head[0]===0x50&&head[1]===0x4B)) return {name:file.name,error:"HWPX(압축 파일) 형식이 아닙니다."};
  const zip=await readZip(buf);
  const findings=[];
  const htxt=await zip.text("Contents/header.xml");
  let st;
  if(htxt===null){
    st={char:{},para:{},secCnt:null};
    findings.push({rule:"S1",level:"mid",title:"머리 정보 파일(header.xml)이 없습니다",
      text:"글꼴·문단 모양을 담는 Contents/header.xml이 없습니다. 이런 파일을 한글이 어떻게 여는지는 아직 확인하지 못했습니다. 표 높이는 기본값(10pt, 줄간격 160%)으로 어림했습니다.",
      where:"Contents/header.xml"});
  } else st=readStyles(parseXml(htxt,"header.xml"));
  const secFiles=zip.names.filter(n=>/^Contents\/section\d+\.xml$/.test(n)).sort((a,b)=>parseInt(a.match(/\d+/)[0])-parseInt(b.match(/\d+/)[0]));
  if (!secFiles.length) throw new Error("본문 섹션이 없는 파일입니다.");
  // S1
  let hpfSecs=null;
  const hpf=await zip.text("Contents/content.hpf");
  if(hpf){ const hd=parseXml(hpf,"content.hpf"); hpfSecs=all(hd,"item").map(i=>i.getAttribute("href")||"").filter(h=>/section\d+\.xml$/.test(h)); }
  const missing=(hpfSecs||[]).filter(h=>!zip.has(h.startsWith("Contents/")?h:"Contents/"+h.replace(/^\.?\//,"")));
  if(st.secCnt!==null&&st.secCnt!==secFiles.length){
    findings.push({rule:"S1",level:"hi",title:"선언한 섹션 수와 실제 섹션 수가 다릅니다",
      text:`머리 정보(header.xml)는 섹션 ${st.secCnt}개를 선언했는데, 파일 안에는 섹션 ${secFiles.length}개만 있습니다. 같은 상태의 서식이 한글에서 열리지 않은 적이 있습니다.`,
      where:"Contents/header.xml의 secCnt 값"});
  }
  if(missing.length){
    findings.push({rule:"S1",level:"hi",title:"목록에 있는 섹션 파일이 실제로 없습니다",
      text:`content.hpf 목록에 ${missing.join(", ")}가 있지만 파일 안에 없습니다.`, where:"Contents/content.hpf"});
  }
  // T1/T2
  let tcount=0, tables=0;
  for(let si=0;si<secFiles.length;si++){
    const sdoc=parseXml(await zip.text(secFiles[si]),secFiles[si]);
    const body=bodyHeight(sdoc)||65762;
    const tbls=all(sdoc,"tbl");
    for(const tbl of tbls){
      tcount++; tables++;
      const nestedIn=(()=>{let e=tbl.parentElement;while(e){if(e.localName==="tbl")return true;e=e.parentElement;}return false;})();
      const info=tableInfo(tbl,st);
      const loc=`섹션 ${si+1} · 문서에서 ${tcount}번째 표${nestedIn?"(표 안의 표)":""} · ${info.rowCount}행` + (showCellText ? ` · 첫 칸 “${(info.firstText||"(빈 칸)").slice(0,24)}${(info.firstText||"").length>24?"…":""}”` : "");
      const H=mm(info.height), B=mm(body), R=mm(info.maxRow);
      const sizeTxt=`추정 높이 약 ${Math.round(H)}mm, 본문 영역 높이 약 ${Math.round(B)}mm`;
      if(info.treatAsChar && info.height>body*0.95){
        findings.push({rule:"T1",level:"hi",title:"‘글자처럼 취급’ 표가 한 쪽보다 길 수 있습니다",
          text:`${sizeTxt}. 이렇게 놓인 표는 쪽을 넘겨 나뉘지 않아, 한 쪽보다 길면 아랫부분이 잘립니다. 한글에서 이 표의 ‘표/셀 속성 → 기본 → 글자처럼 취급’을 끄고, ‘쪽 경계에서’를 ‘셀 단위로 나눔’으로 두는 방법이 있습니다.`, where:loc});
      } else if(info.treatAsChar && info.height>body*0.6){
        findings.push({rule:"T1",level:"mid",title:"‘글자처럼 취급’ 표가 쪽의 절반 이상을 차지합니다",
          text:`${sizeTxt}. 잘리지는 않더라도, 앞 내용이 길면 표 전체가 다음 쪽으로 넘어가 앞쪽에 큰 빈 곳이 생길 수 있습니다.`, where:loc});
      }
      if(!info.treatAsChar && info.pageBreak==="NONE" && info.height>body*0.95){
        findings.push({rule:"T2",level:"hi",title:"‘나누지 않음’으로 설정된 표가 한 쪽보다 길 수 있습니다",
          text:`${sizeTxt}. 나누지 않는 표는 통째로 다음 쪽 맨 위로 옮겨지고, 한 쪽보다 길면 쪽 아래로 넘쳐 잘립니다. 한글에서 ‘표/셀 속성 → 표 → 쪽 경계에서’를 ‘셀 단위로 나눔’으로 바꾸는 방법이 있습니다.`, where:loc});
      }
      if(!info.treatAsChar && info.pageBreak==="TABLE" && info.maxRow>body*0.95){
        findings.push({rule:"T2",level:"hi",title:"행 단위로 넘기는 표에 한 쪽보다 긴 행이 있습니다",
          text:`가장 긴 행의 추정 높이 약 ${Math.round(R)}mm, 본문 영역 높이 약 ${Math.round(B)}mm. ‘쪽 경계에서: 나눔(행 단위)’ 표는 행 하나를 쪽 사이에서 나누지 않아, 한 쪽보다 긴 행은 아래가 잘립니다. ‘셀 단위로 나눔’으로 바꾸거나 긴 칸을 여러 행으로 나누는 방법이 있습니다.`, where:loc});
      }
    }
  }
  return {name:file.name,findings,tables,sections:secFiles.length};
}
return checkFile;
};
