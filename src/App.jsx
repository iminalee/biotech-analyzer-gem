import { useState, useRef, useEffect } from "react";

const SECTIONS = [
  "Unmet Medical Need / Problem","Science & MOA","Clinical Evidence / Pipeline",
  "Market Size (TAM/SAM/SOM)","Competitive Landscape","IP & Regulatory Strategy",
  "Business Model & Go-to-Market","Team & Advisors","Financials & Use of Funds","Exit Strategy",
];

const STAGE_CRITERIA = `
Stage criteria for biotech IR decks:
- Seed: Problem/hypothesis, early science concept, founding team quality, rough TAM, initial IP concept. Clinical data NOT expected.
- Pre-A: MOA clarity, early preclinical data, IP filing initiated, refined market sizing, first hires beyond founders.
- Series A: POC preclinical data, IND-enabling studies, regulatory path defined, lead compound identified, key scientific hires.
- Series B: Phase 1 or Phase 2 initiated, safety/efficacy signals, partnerships or LOIs, detailed competitive moat, CFO on board.
- Series C: Phase 2/3 data, partnership/licensing deals, commercialization plan, revenue visibility.
- Pre-IPO: Phase 3 or commercial stage, near-revenue or revenue, full C-suite, S-1 ready financials.
`;

const MAX_PDF_BYTES = 20 * 1024 * 1024;

const STAGES = ["Seed","Pre-A","Series A","Series B","Series C","Pre-IPO"];
const READINESS = ["Not Ready","Seed Ready","Pre-A Ready","Series A Ready","Series B Ready","Series C Ready","Pre-IPO Ready"];
const SECTION_STATUS = ["strong","moderate","weak","missing"];

const SYSTEM_PROMPT = `You are a senior biotech venture capital analyst. Analyze the IR deck and emit a structured assessment in the configured output format.
${STAGE_CRITERIA}
Detect funding stage from deck content. If ambiguous between two stages, set stage_confidence to "low" and populate ambiguous_stages.

Field guidance:
- All scores are 0-100 integers.
- Section status: "strong" | "moderate" | "weak" | "missing".
- Korean text fields: stage_rationale max 30 words; section strength/weakness/investor_question max 20 words; overall_summary 2-3 sentences.
- dual_perspective: provide when stage_confidence is "low", otherwise null.

Sections to evaluate (use these English names verbatim): ${SECTIONS.join(", ")}`;

const SECTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["name","score","status","strength","weakness","investor_question"],
  properties: {
    name: {type: "string", enum: SECTIONS},
    score: {type: "integer"},
    status: {type: "string", enum: SECTION_STATUS},
    strength: {type: "string"},
    weakness: {type: "string"},
    investor_question: {type: "string"},
  },
};

const DUAL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["stage_a","stage_a_score","stage_a_verdict","stage_a_gaps","stage_b","stage_b_score","stage_b_verdict","stage_b_gaps"],
  properties: {
    stage_a: {type: "string", enum: STAGES},
    stage_a_score: {type: "integer"},
    stage_a_verdict: {type: "string"},
    stage_a_gaps: {type: "array", items: {type: "string"}},
    stage_b: {type: "string", enum: STAGES},
    stage_b_score: {type: "integer"},
    stage_b_verdict: {type: "string"},
    stage_b_gaps: {type: "array", items: {type: "string"}},
  },
};

const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "detected_stage","stage_confidence","ambiguous_stages","stage_rationale",
    "stage_criteria_met","stage_criteria_missing","overall_score","overall_summary",
    "vc_readiness","sections","top_priorities","biotech_specific_risks","dual_perspective",
  ],
  properties: {
    detected_stage: {type: "string", enum: STAGES},
    stage_confidence: {type: "string", enum: ["high","low"]},
    ambiguous_stages: {anyOf: [{type: "null"}, {type: "array", items: {type: "string", enum: STAGES}}]},
    stage_rationale: {type: "string"},
    stage_criteria_met: {type: "array", items: {type: "string"}},
    stage_criteria_missing: {type: "array", items: {type: "string"}},
    overall_score: {type: "integer"},
    overall_summary: {type: "string"},
    vc_readiness: {type: "string", enum: READINESS},
    sections: {type: "array", items: SECTION_SCHEMA},
    top_priorities: {type: "array", items: {type: "string"}},
    biotech_specific_risks: {type: "array", items: {type: "string"}},
    dual_perspective: {anyOf: [{type: "null"}, DUAL_SCHEMA]},
  },
};

const STATUS = {
  strong:  {label:"강점",    color:"#16a34a",bg:"#f0fdf4",border:"#bbf7d0",dot:"#22c55e"},
  moderate:{label:"보통",    color:"#d97706",bg:"#fffbeb",border:"#fde68a",dot:"#f59e0b"},
  weak:    {label:"보완필요",color:"#dc2626",bg:"#fef2f2",border:"#fecaca",dot:"#ef4444"},
  missing: {label:"미포함",  color:"#6b7280",bg:"#f9fafb",border:"#e5e7eb",dot:"#9ca3af"},
};
const STAGE_COLOR = {
  "Seed":    {color:"#7c3aed",bg:"#f5f3ff",border:"#ddd6fe"},
  "Pre-A":   {color:"#2563eb",bg:"#eff6ff",border:"#bfdbfe"},
  "Series A":{color:"#0891b2",bg:"#ecfeff",border:"#a5f3fc"},
  "Series B":{color:"#16a34a",bg:"#f0fdf4",border:"#bbf7d0"},
  "Series C":{color:"#d97706",bg:"#fffbeb",border:"#fde68a"},
  "Pre-IPO": {color:"#dc2626",bg:"#fef2f2",border:"#fecaca"},
};
const READINESS_COLOR = {
  "Not Ready":     {color:"#6b7280",bg:"#f9fafb",border:"#e5e7eb"},
  "Seed Ready":    {color:"#7c3aed",bg:"#f5f3ff",border:"#ddd6fe"},
  "Pre-A Ready":   {color:"#2563eb",bg:"#eff6ff",border:"#bfdbfe"},
  "Series A Ready":{color:"#0891b2",bg:"#ecfeff",border:"#a5f3fc"},
  "Series B Ready":{color:"#16a34a",bg:"#f0fdf4",border:"#bbf7d0"},
  "Series C Ready":{color:"#d97706",bg:"#fffbeb",border:"#fde68a"},
  "Pre-IPO Ready": {color:"#dc2626",bg:"#fef2f2",border:"#fecaca"},
};

function ScoreCircle({score}) {
  const r=28,c=2*Math.PI*r,offset=c-(score/100)*c;
  const color=score>=70?"#16a34a":score>=45?"#d97706":"#dc2626";
  return <svg width="72" height="72" viewBox="0 0 72 72">
    <circle cx="36" cy="36" r={r} fill="none" stroke="#f3f4f6" strokeWidth="6"/>
    <circle cx="36" cy="36" r={r} fill="none" stroke={color} strokeWidth="6"
      strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round" transform="rotate(-90 36 36)"/>
    <text x="36" y="40" textAnchor="middle" fill={color} fontSize="14" fontWeight="700">{score}</text>
  </svg>;
}

function MiniBar({score}) {
  const color=score>=70?"#16a34a":score>=45?"#d97706":"#dc2626";
  return <div style={{display:"flex",alignItems:"center",gap:8}}>
    <div style={{flex:1,height:4,background:"#f3f4f6",borderRadius:9999,overflow:"hidden"}}>
      <div style={{width:`${score}%`,height:"100%",background:color,borderRadius:9999}}/>
    </div>
    <span style={{fontSize:11,color:"#6b7280",minWidth:20}}>{score}</span>
  </div>;
}

export default function App() {
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [drag, setDrag] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const fileRef = useRef();
  const reportRef = useRef();



  const toBase64 = f => new Promise((res,rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = () => rej(new Error("파일 읽기 실패"));
    r.readAsDataURL(f);
  });

  const analyze = async () => {
    if (!file) return;
    setLoading(true); setError(null); setReport(null);
    try {
      const b64 = await toBase64(file);
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 8000,
          system: SYSTEM_PROMPT,
          thinking: { type: "adaptive" },
          output_config: {
            effort: "medium",
            format: { type: "json_schema", schema: REPORT_SCHEMA },
          },
          messages: [{role: "user", content: [
            {type: "document", source: {type: "base64", media_type: "application/pdf", data: b64}},
            {type: "text", text: "위 IR 덱을 분석하세요."},
          ]}],
        }),
      });
      if (!res.ok) {
        if (res.status === 413) { setError("PDF가 서버 본문 용량 한도를 초과했습니다. 더 작은 PDF를 사용해주세요."); return; }
        if (res.status === 504) { setError("분석이 시간 한도를 초과했습니다. 더 작은 PDF로 시도해주세요."); return; }
        const errText = (await res.text()).slice(0, 300);
        setError(`서버 오류 (${res.status}): ${errText}`);
        return;
      }
      const data = await res.json();
      if (data.error) { setError(`API 오류: ${data.error.message}`); return; }
      if (data.stop_reason === "refusal") { setError("분석 거부됨: 안전 정책상 분석할 수 없는 콘텐츠가 포함되어 있습니다."); return; }
      if (data.stop_reason === "max_tokens") { setError("응답이 잘렸습니다. PDF가 너무 크거나 분석이 지나치게 상세할 수 있습니다."); return; }
      if (data.stop_reason === "model_context_window_exceeded") { setError("PDF가 모델의 컨텍스트 한도를 초과했습니다. 더 작은 PDF로 분할해주세요."); return; }
      const txt = data.content?.find(b=>b.type==="text")?.text||"";
      setReport(JSON.parse(txt));
    } catch(e) {
      setError(`분석 실패: ${e.message}`);
    } finally { setLoading(false); }
  };

  const handleDownloadPDF = () => {
    if (!report) return;
    const stC = STAGE_COLOR[report.detected_stage] || STAGE_COLOR["Seed"];
    const rC = READINESS_COLOR[report.vc_readiness] || READINESS_COLOR["Not Ready"];

    const scoreColor = (s) => s >= 70 ? "#16a34a" : s >= 45 ? "#d97706" : "#dc2626";
    const st = (status) => STATUS[status] || STATUS.weak;

    const sectionRows = report.sections?.map((s,i) => {
      const stObj = st(s.status);
      return `<tr>
        <td style="padding:6px 8px;font-size:12px;color:#6b7280">${i+1}</td>
        <td style="padding:6px 8px;font-size:13px">${s.name}</td>
        <td style="padding:6px 8px">
          <div style="display:flex;align-items:center;gap:8px">
            <div style="flex:1;height:4px;background:#f3f4f6;border-radius:4px;overflow:hidden">
              <div style="width:${s.score}%;height:100%;background:${scoreColor(s.score)};border-radius:4px"></div>
            </div>
            <span style="font-size:12px;color:#6b7280;min-width:20px">${s.score}</span>
          </div>
        </td>
        <td style="padding:6px 8px"><span style="font-size:11px;padding:2px 8px;border-radius:10px;border:1px solid ${stObj.border};color:${stObj.color};background:${stObj.bg}">${stObj.label}</span></td>
      </tr>`;
    }).join("");

    const sectionCards = report.sections?.map((s,i) => {
      const stObj = st(s.status);
      return `<div style="border:1px solid ${stObj.border};border-radius:10px;padding:14px;margin-bottom:10px;page-break-inside:avoid">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
          <span style="font-size:11px;color:#9ca3af">${String(i+1).padStart(2,"0")}</span>
          <div style="width:7px;height:7px;border-radius:50%;background:${stObj.dot}"></div>
          <span style="flex:1;font-size:14px;font-weight:600">${s.name}</span>
          <span style="font-size:15px;font-weight:700;color:${scoreColor(s.score)}">${s.score}</span>
          <span style="font-size:11px;padding:2px 8px;border-radius:10px;border:1px solid ${stObj.border};color:${stObj.color};background:${stObj.bg}">${stObj.label}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
          <div style="background:#f0fdf4;border-radius:8px;padding:10px">
            <div style="font-size:11px;font-weight:600;color:#16a34a;margin-bottom:4px">✓ 강점</div>
            <div style="font-size:12px;color:#374151;line-height:1.5">${s.strength}</div>
          </div>
          <div style="background:#fef2f2;border-radius:8px;padding:10px">
            <div style="font-size:11px;font-weight:600;color:#dc2626;margin-bottom:4px">△ 약점</div>
            <div style="font-size:12px;color:#374151;line-height:1.5">${s.weakness}</div>
          </div>
        </div>
        <div style="background:#f0f9ff;border-radius:8px;padding:10px">
          <div style="font-size:11px;font-weight:600;color:#0369a1;margin-bottom:4px">💬 예상 투자자 질문</div>
          <div style="font-size:12px;color:#374151;font-style:italic">${s.investor_question}</div>
        </div>
      </div>`;
    }).join("");

    const dualHtml = report.dual_perspective ? `
      <div style="border:1px solid #fde68a;border-radius:12px;padding:16px;margin-bottom:16px;page-break-inside:avoid">
        <div style="font-size:12px;font-weight:600;color:#d97706;margin-bottom:12px">🔍 두 단계 관점 비교 평가</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          ${[{stage:report.dual_perspective.stage_a,score:report.dual_perspective.stage_a_score,verdict:report.dual_perspective.stage_a_verdict,gaps:report.dual_perspective.stage_a_gaps},
             {stage:report.dual_perspective.stage_b,score:report.dual_perspective.stage_b_score,verdict:report.dual_perspective.stage_b_verdict,gaps:report.dual_perspective.stage_b_gaps}
          ].map(({stage,score,verdict,gaps})=>{
            const c=STAGE_COLOR[stage]||STAGE_COLOR["Seed"];
            return `<div style="border:1px solid ${c.border};border-radius:10px;padding:12px;background:${c.bg}">
              <div style="display:flex;justify-content:space-between;margin-bottom:6px">
                <span style="font-weight:700;color:${c.color}">${stage} 관점</span>
                <span style="font-weight:800;font-size:18px;color:${scoreColor(score)}">${score}</span>
              </div>
              <p style="font-size:12px;color:#374151;margin:0 0 8px;line-height:1.5">${verdict}</p>
              ${gaps?.map(g=>`<div style="font-size:11px;color:#4b5563;margin-bottom:2px">• ${g}</div>`).join("")}
            </div>`;
          }).join("")}
        </div>
      </div>` : "";

    const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8">
      <title>IR 분석 리포트 - ${file?.name || ""}</title>
      <style>
        @page { size: A4; margin: 15mm; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: -apple-system, 'Helvetica Neue', sans-serif; color: #111827; background: #fff; font-size: 13px; line-height: 1.5; }
        .header { border-bottom: 2px solid #e5e7eb; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; }
        .card { border: 1px solid #e5e7eb; border-radius: 10px; padding: 16px; margin-bottom: 14px; page-break-inside: avoid; }
        table { width: 100%; border-collapse: collapse; }
        th { font-size: 11px; color: #6b7280; text-align: left; padding: 6px 8px; border-bottom: 1px solid #e5e7eb; }
        .footer { margin-top: 20px; text-align: center; font-size: 11px; color: #d1d5db; border-top: 1px solid #f3f4f6; padding-top: 10px; }
        @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
      </style></head><body>
      <div class="header">
        <div>
          <div style="font-size:20px;font-weight:700;margin-bottom:2px">IR 덱 분석 리포트</div>
          <div style="font-size:12px;color:#6b7280">${file?.name || ""}</div>
        </div>
        <div style="text-align:right;font-size:11px;color:#9ca3af">BioTech Pitch Analyzer<br>${new Date().toLocaleDateString("ko-KR")}</div>
      </div>

      <div style="background:${stC.bg};border:1px solid ${stC.border};border-radius:10px;padding:14px;margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
          <span style="font-size:11px;font-weight:600;color:${stC.color};text-transform:uppercase;letter-spacing:0.05em">감지된 투자 단계</span>
          <span style="font-size:13px;font-weight:700;color:${stC.color};background:#fff;border:1px solid ${stC.border};padding:2px 10px;border-radius:20px">${report.detected_stage}</span>
          ${report.stage_confidence==="low"?`<span style="font-size:11px;color:#d97706;background:#fffbeb;border:1px solid #fde68a;padding:2px 8px;border-radius:20px">⚠️ 단계 불명확</span>`:""}
        </div>
        <p style="font-size:13px;color:#374151">${report.stage_rationale}</p>
      </div>

      ${dualHtml}

      <div class="card" style="display:flex;gap:20px;align-items:flex-start">
        <div style="text-align:center;min-width:72px">
          <div style="font-size:36px;font-weight:800;color:${scoreColor(report.overall_score)}">${report.overall_score}</div>
          <div style="font-size:11px;color:#6b7280">/ 100</div>
        </div>
        <div style="flex:1">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">
            <span style="font-weight:700;font-size:16px">종합 준비도</span>
            <span style="font-size:12px;padding:3px 10px;border-radius:20px;font-weight:600;border:1px solid ${rC.border};color:${rC.color};background:${rC.bg}">${report.vc_readiness}</span>
          </div>
          <p style="font-size:13px;color:#4b5563;line-height:1.7">${report.overall_summary}</p>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px">
        ${[{title:`✅ ${report.detected_stage} 기준 충족`,items:report.stage_criteria_met,color:"#16a34a",bg:"#f0fdf4",border:"#bbf7d0"},
           {title:`❌ ${report.detected_stage} 기준 미충족`,items:report.stage_criteria_missing,color:"#dc2626",bg:"#fef2f2",border:"#fecaca"}
        ].map(({title,items,color,bg,border})=>`
          <div style="background:${bg};border:1px solid ${border};border-radius:10px;padding:14px">
            <div style="font-size:12px;font-weight:600;color:${color};margin-bottom:8px">${title}</div>
            ${items?.map(item=>`<div style="font-size:12px;color:#374151;margin-bottom:4px">• ${item}</div>`).join("")}
          </div>`).join("")}
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px">
        ${[{title:"⚡ 개선 우선순위 Top 3",color:"#d97706",bg:"#fffbeb",border:"#fde68a",items:report.top_priorities},
           {title:"⚠️ 바이오텍 핵심 리스크",color:"#dc2626",bg:"#fef2f2",border:"#fecaca",items:report.biotech_specific_risks}
        ].map(({title,color,bg,border,items})=>`
          <div style="background:${bg};border:1px solid ${border};border-radius:10px;padding:14px">
            <div style="font-size:12px;font-weight:600;color:${color};margin-bottom:8px">${title}</div>
            ${items?.map((item,i)=>`<div style="display:flex;gap:6px;margin-bottom:5px"><span style="color:${color};font-weight:700;font-size:12px">${i+1}.</span><span style="font-size:12px;color:#374151">${item}</span></div>`).join("")}
          </div>`).join("")}
      </div>

      <div class="card">
        <div style="font-size:11px;font-weight:600;color:#6b7280;margin-bottom:12px;text-transform:uppercase;letter-spacing:0.05em">섹션별 점수 (${report.detected_stage} 기준)</div>
        <table><thead><tr>
          <th>#</th><th>섹션</th><th>점수</th><th>상태</th>
        </tr></thead><tbody>${sectionRows}</tbody></table>
      </div>

      <div style="font-size:11px;font-weight:600;color:#6b7280;margin-bottom:10px;text-transform:uppercase;letter-spacing:0.05em">섹션별 상세 분석</div>
      ${sectionCards}

      <div class="footer">BioTech Pitch Analyzer · ${report.detected_stage} 기준 평가 · ${file?.name}</div>
    </body></html>`;

    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `IR_분석_리포트_${(file?.name||"deck").replace(".pdf","")}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onFileSelect = (f) => {
    if (f?.type !== "application/pdf") { setError("PDF 파일만 업로드 가능합니다."); return; }
    if (f.size > MAX_PDF_BYTES) {
      setError(`PDF가 너무 큽니다 (${(f.size/1024/1024).toFixed(1)} MB). 서버 본문 용량 제한으로 ${MAX_PDF_BYTES/1024/1024} MB 이하만 처리 가능합니다.`);
      return;
    }
    setFile(f); setReport(null); setError(null);
  };
  const onDrop = e => { e.preventDefault(); setDrag(false); onFileSelect(e.dataTransfer.files[0]); };
  const onSelect = e => onFileSelect(e.target.files[0]);
  const reset = () => { setFile(null); setReport(null); setError(null); setExpanded(new Set()); };

  const stageC = report ? (STAGE_COLOR[report.detected_stage]||STAGE_COLOR["Seed"]) : null;
  const rdC = report ? (READINESS_COLOR[report.vc_readiness]||READINESS_COLOR["Not Ready"]) : null;

  return (
    <div style={{fontFamily:"'Inter',-apple-system,sans-serif",background:"#f8fafc",minHeight:"100vh",color:"#111827"}}>
      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        @media print {
          .section-detail { display: block !important; page-break-inside: avoid; }
          .section-toggle-icon { display: none !important; }
        }
      `}</style>

      {/* Nav */}
      <div style={{background:"#fff",borderBottom:"1px solid #e5e7eb",padding:"0 24px",display:"flex",alignItems:"center",justifyContent:"space-between",height:56}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <div style={{width:28,height:28,borderRadius:6,background:"linear-gradient(135deg,#2563eb,#16a34a)",display:"flex",alignItems:"center",justifyContent:"center"}}>
            <span style={{color:"#fff",fontSize:12,fontWeight:700}}>B</span>
          </div>
          <span style={{fontWeight:600,fontSize:14}}>BioTech Pitch Analyzer</span>
          <span style={{fontSize:11,color:"#9ca3af"}}>VC Grade · Stage-Aware</span>
        </div>
        {report && (
          <div style={{display:"flex",gap:8}}>
            <button onClick={handleDownloadPDF} 
              style={{fontSize:13,color:"#fff",background:"#2563eb",border:"none",borderRadius:6,padding:"6px 16px",cursor:"pointer",fontWeight:500}}>
              ⬇️ 리포트 다운로드
            </button>
            <button onClick={reset}
              style={{fontSize:13,color:"#6b7280",background:"none",border:"1px solid #e5e7eb",borderRadius:6,padding:"5px 14px",cursor:"pointer"}}>
              ← 새 분석
            </button>
          </div>
        )}
      </div>

      <div style={{maxWidth:800,margin:"0 auto",padding:"32px 20px"}}>

        {/* Upload Zone */}
        {!loading && !report && (
          <>
            <div style={{textAlign:"center",marginBottom:28}}>
              <h1 style={{fontSize:24,fontWeight:700,margin:"0 0 8px"}}>IR 덱 자동 분석</h1>
              <p style={{fontSize:14,color:"#6b7280",margin:0}}>PDF를 업로드하고 분석을 실행하세요</p>
            </div>

            {/* Drop zone */}
            <div onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)} onDrop={onDrop}
              style={{border:`2px dashed ${drag?"#2563eb":file?"#16a34a":"#d1d5db"}`,borderRadius:16,padding:"40px",textAlign:"center",
                background:drag?"#eff6ff":file?"#f0fdf4":"#fff",transition:"all 0.15s"}}>
              <input ref={fileRef} id="file-input" type="file" accept="application/pdf" onChange={onSelect} style={{display:"none"}}/>
              {file ? (
                <div>
                  <div style={{fontSize:36,marginBottom:8}}>✅</div>
                  <div style={{fontWeight:600,color:"#16a34a",marginBottom:4}}>{file.name}</div>
                  <div style={{fontSize:12,color:"#6b7280",marginBottom:14}}>{(file.size/1024/1024).toFixed(1)} MB</div>
                  <label htmlFor="file-input"
                    style={{display:"inline-block",fontSize:13,color:"#2563eb",background:"#eff6ff",border:"1px solid #bfdbfe",borderRadius:8,padding:"7px 18px",cursor:"pointer",fontWeight:500}}>
                    📂 파일 변경
                  </label>
                </div>
              ) : (
                <div>
                  <div style={{fontSize:40,marginBottom:12}}>📄</div>
                  <div style={{fontWeight:600,color:"#374151",marginBottom:4}}>PDF 파일을 드래그해서 올리거나</div>
                  <div style={{fontSize:13,color:"#9ca3af",marginBottom:16}}>최대 {MAX_PDF_BYTES/1024/1024} MB · PDF only</div>
                  <label htmlFor="file-input"
                    style={{display:"inline-block",fontSize:13,color:"#fff",background:"#2563eb",border:"none",borderRadius:8,padding:"8px 20px",cursor:"pointer",fontWeight:600}}>
                    📂 파일 찾기
                  </label>
                </div>
              )}
            </div>

            {/* Analyze Button */}
            {file && (
              <button onClick={analyze}
                style={{width:"100%",marginTop:16,padding:"14px",fontSize:16,fontWeight:700,color:"#fff",
                  background:"linear-gradient(135deg,#2563eb,#16a34a)",border:"none",borderRadius:12,cursor:"pointer"}}>
                🔬 분석 시작
              </button>
            )}

            {error && <div style={{marginTop:16,padding:"12px 16px",background:"#fef2f2",border:"1px solid #fecaca",borderRadius:10,fontSize:13,color:"#dc2626"}}>⚠️ {error}</div>}

            <div style={{marginTop:20,display:"flex",flexWrap:"wrap",gap:6,justifyContent:"center"}}>
              {Object.entries(STAGE_COLOR).map(([s,c])=>(
                <span key={s} style={{fontSize:11,padding:"3px 10px",borderRadius:20,border:`1px solid ${c.border}`,color:c.color,background:c.bg}}>{s}</span>
              ))}
            </div>
          </>
        )}

        {/* Loading */}
        {loading && (
          <div style={{textAlign:"center",marginTop:80}}>
            <div style={{width:44,height:44,border:"3px solid #e5e7eb",borderTop:"3px solid #2563eb",borderRadius:"50%",margin:"0 auto 20px",animation:"spin 0.8s linear infinite"}}/>
            <div style={{fontWeight:600,color:"#374151",marginBottom:4}}>분석 중입니다...</div>
            <div style={{fontSize:13,color:"#9ca3af"}}>{file?.name} · 투자 단계 감지 + 10개 섹션 평가 · 30~60초 소요</div>
          </div>
        )}

        {/* Report */}
        {report && (
          <div ref={reportRef} style={{background:"#f8fafc",padding:4}}>

            {/* Stage Banner */}
            <div style={{background:stageC.bg,border:`1px solid ${stageC.border}`,borderRadius:12,padding:"14px 20px",marginBottom:14}}>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                <span style={{fontSize:12,fontWeight:600,color:stageC.color,textTransform:"uppercase",letterSpacing:"0.05em"}}>감지된 투자 단계</span>
                <span style={{fontSize:13,fontWeight:700,color:stageC.color,background:"#fff",border:`1px solid ${stageC.border}`,padding:"2px 10px",borderRadius:20}}>{report.detected_stage}</span>
                {report.stage_confidence==="low" && <span style={{fontSize:11,color:"#d97706",background:"#fffbeb",border:"1px solid #fde68a",padding:"2px 8px",borderRadius:20}}>⚠️ 단계 불명확</span>}
              </div>
              <p style={{fontSize:13,color:"#374151",margin:0,lineHeight:1.6}}>{report.stage_rationale}</p>
            </div>

            {/* Dual Perspective */}
            {report.dual_perspective && (
              <div style={{background:"#fff",border:"1px solid #fde68a",borderRadius:12,padding:18,marginBottom:14}}>
                <div style={{fontSize:12,fontWeight:600,color:"#d97706",marginBottom:14}}>🔍 두 단계 관점 비교 평가</div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
                  {[{stage:report.dual_perspective.stage_a,score:report.dual_perspective.stage_a_score,verdict:report.dual_perspective.stage_a_verdict,gaps:report.dual_perspective.stage_a_gaps},
                    {stage:report.dual_perspective.stage_b,score:report.dual_perspective.stage_b_score,verdict:report.dual_perspective.stage_b_verdict,gaps:report.dual_perspective.stage_b_gaps}
                  ].map(({stage,score,verdict,gaps})=>{
                    const c=STAGE_COLOR[stage]||STAGE_COLOR["Seed"];
                    const sc=score>=70?"#16a34a":score>=45?"#d97706":"#dc2626";
                    return <div key={stage} style={{border:`1px solid ${c.border}`,borderRadius:10,padding:14,background:c.bg}}>
                      <div style={{display:"flex",justifyContent:"space-between",marginBottom:8}}>
                        <span style={{fontWeight:700,color:c.color,fontSize:14}}>{stage} 관점</span>
                        <span style={{fontWeight:800,fontSize:20,color:sc}}>{score}</span>
                      </div>
                      <p style={{fontSize:13,color:"#374151",marginBottom:10,lineHeight:1.5}}>{verdict}</p>
                      {gaps?.map((g,i)=><div key={i} style={{fontSize:12,color:"#4b5563",marginBottom:3}}>• {g}</div>)}
                    </div>;
                  })}
                </div>
              </div>
            )}

            {/* Hero */}
            <div style={{background:"#fff",border:"1px solid #e5e7eb",borderRadius:16,padding:22,marginBottom:14,display:"flex",gap:20,alignItems:"flex-start"}}>
              <ScoreCircle score={report.overall_score}/>
              <div style={{flex:1}}>
                <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8,flexWrap:"wrap"}}>
                  <span style={{fontWeight:700,fontSize:17}}>종합 준비도</span>
                  <span style={{fontSize:12,padding:"3px 10px",borderRadius:20,fontWeight:600,border:`1px solid ${rdC.border}`,color:rdC.color,background:rdC.bg}}>{report.vc_readiness}</span>
                  <span style={{fontSize:11,color:"#9ca3af"}}>{report.detected_stage} 기준 평가</span>
                </div>
                <p style={{fontSize:14,color:"#4b5563",lineHeight:1.7,margin:0}}>{report.overall_summary}</p>
              </div>
            </div>

            {/* Stage Criteria */}
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:14}}>
              {[{title:`✅ ${report.detected_stage} 기준 충족`,items:report.stage_criteria_met,color:"#16a34a",bg:"#f0fdf4",border:"#bbf7d0"},
                {title:`❌ ${report.detected_stage} 기준 미충족`,items:report.stage_criteria_missing,color:"#dc2626",bg:"#fef2f2",border:"#fecaca"}
              ].map(({title,items,color,bg,border})=>(
                <div key={title} style={{background:bg,border:`1px solid ${border}`,borderRadius:12,padding:16}}>
                  <div style={{fontSize:12,fontWeight:600,color,marginBottom:10}}>{title}</div>
                  {items?.map((item,i)=><div key={i} style={{fontSize:13,color:"#374151",marginBottom:5}}>• {item}</div>)}
                </div>
              ))}
            </div>

            {/* Priority + Risk */}
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:14}}>
              {[{title:"⚡ 개선 우선순위 Top 3",color:"#d97706",bg:"#fffbeb",border:"#fde68a",items:report.top_priorities},
                {title:"⚠️ 바이오텍 핵심 리스크",color:"#dc2626",bg:"#fef2f2",border:"#fecaca",items:report.biotech_specific_risks}
              ].map(({title,color,bg,border,items})=>(
                <div key={title} style={{background:bg,border:`1px solid ${border}`,borderRadius:12,padding:16}}>
                  <div style={{fontSize:12,fontWeight:600,color,marginBottom:10}}>{title}</div>
                  {items?.map((item,i)=>(
                    <div key={i} style={{display:"flex",gap:6,marginBottom:6}}>
                      <span style={{color,fontWeight:700,fontSize:12}}>{i+1}.</span>
                      <span style={{fontSize:13,color:"#374151",lineHeight:1.5}}>{item}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            {/* Section Overview */}
            <div style={{background:"#fff",border:"1px solid #e5e7eb",borderRadius:12,padding:18,marginBottom:14}}>
              <div style={{fontSize:11,fontWeight:600,color:"#6b7280",marginBottom:14,textTransform:"uppercase",letterSpacing:"0.05em"}}>섹션별 점수 ({report.detected_stage} 기준)</div>
              {report.sections?.map((s,i)=>{
                const st=STATUS[s.status]||STATUS.weak;
                return <div key={i} style={{display:"flex",alignItems:"center",gap:10,marginBottom:10}}>
                  <span style={{fontSize:11,color:"#9ca3af",width:18}}>{i+1}</span>
                  <span style={{fontSize:13,color:"#374151",minWidth:210}}>{s.name}</span>
                  <div style={{flex:1}}><MiniBar score={s.score}/></div>
                  <span style={{fontSize:11,padding:"2px 8px",borderRadius:10,border:`1px solid ${st.border}`,color:st.color,background:st.bg,minWidth:52,textAlign:"center"}}>{st.label}</span>
                </div>;
              })}
            </div>

            {/* Section Cards */}
            <div style={{fontSize:11,fontWeight:600,color:"#6b7280",marginBottom:10,textTransform:"uppercase",letterSpacing:"0.05em"}}>섹션별 상세 분석</div>
            {report.sections?.map((s,i)=>{
              const st=STATUS[s.status]||STATUS.weak;
              const open=expanded.has(i);
              return <div key={i} className="section-card" style={{background:"#fff",border:`1px solid ${open?st.border:"#e5e7eb"}`,borderRadius:12,overflow:"hidden",marginBottom:8}}>
                <button onClick={()=>setExpanded(prev => { const next = new Set(prev); if (next.has(i)) next.delete(i); else next.add(i); return next; })}
                  style={{width:"100%",display:"flex",alignItems:"center",gap:10,padding:"13px 16px",background:"none",border:"none",cursor:"pointer",textAlign:"left"}}>
                  <span style={{fontSize:11,color:"#9ca3af",width:20}}>{String(i+1).padStart(2,"0")}</span>
                  <div style={{width:7,height:7,borderRadius:"50%",background:st.dot,flexShrink:0}}/>
                  <span style={{flex:1,fontSize:14,fontWeight:500,color:"#111827"}}>{s.name}</span>
                  <span style={{fontSize:14,fontWeight:700,color:st.color}}>{s.score}</span>
                  <span style={{fontSize:11,padding:"2px 8px",borderRadius:10,border:`1px solid ${st.border}`,color:st.color,background:st.bg}}>{st.label}</span>
                  <span className="section-toggle-icon" style={{fontSize:11,color:"#9ca3af"}}>{open?"▲":"▼"}</span>
                </button>
                <div className="section-detail" style={{display: open ? "block" : "none", padding:"0 16px 16px",borderTop:"1px solid #f3f4f6"}}>
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginTop:10}}>
                    <div style={{background:"#f0fdf4",borderRadius:8,padding:12}}>
                      <div style={{fontSize:11,fontWeight:600,color:"#16a34a",marginBottom:6}}>✓ 강점</div>
                      <div style={{fontSize:13,color:"#374151",lineHeight:1.6}}>{s.strength}</div>
                    </div>
                    <div style={{background:"#fef2f2",borderRadius:8,padding:12}}>
                      <div style={{fontSize:11,fontWeight:600,color:"#dc2626",marginBottom:6}}>△ 약점</div>
                      <div style={{fontSize:13,color:"#374151",lineHeight:1.6}}>{s.weakness}</div>
                    </div>
                  </div>
                  <div style={{marginTop:8,background:"#f0f9ff",borderRadius:8,padding:12}}>
                    <div style={{fontSize:11,fontWeight:600,color:"#0369a1",marginBottom:4}}>💬 예상 투자자 질문</div>
                    <div style={{fontSize:13,color:"#374151",fontStyle:"italic"}}>{s.investor_question}</div>
                  </div>
                </div>
              </div>;
            })}

            <div style={{textAlign:"center",marginTop:24,fontSize:12,color:"#d1d5db"}}>
              BioTech Pitch Analyzer · {report.detected_stage} 기준 · {file?.name}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
