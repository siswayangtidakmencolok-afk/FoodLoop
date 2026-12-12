"use client";
import Link from "next/link";
import { useEffect,useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { toLocalDateString } from "@/lib/insights";
import type { FoodItem } from "@/lib/inventory";
import { loadInventory } from "@/lib/inventory-storage";
import type { ExplainResponse,SurplusExplanation,ExplainerFacts } from "@/lib/surplus-explainer";
type State={status:"loading-data"}|{status:"storage-unavailable"}|{status:"empty"}|{status:"idle";items:FoodItem[]}|{status:"requesting";items:FoodItem[]}|{status:"error";items:FoodItem[];message:string}|{status:"done";items:FoodItem[];explanation:SurplusExplanation;facts:ExplainerFacts;model:string};
const muted="text-sm text-[var(--muted)]";
function List({title,entries}:{title:string;entries:string[]}){if(entries.length===0)return null;return <section><h3 className="text-sm font-bold">{title}</h3><ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">{entries.map((entry,i)=><li key={i}>{entry}</li>)}</ul></section>;}
export function DataUsed({facts}:{facts:ExplainerFacts}){const units=facts.quantityByUnit.map(u=>`${u.quantity} ${u.unit}`).join(", ");return <section className={`border-t border-[var(--line)] pt-3 text-xs leading-5 ${muted}`}><h3 className="font-bold text-[var(--foreground)]">Data yang dipakai (dihitung FoodLoop, bukan AI, per {facts.today})</h3><ul className="mt-1 list-disc pl-5"><li>{facts.totalItems} item tercatat{units?` (total: ${units})`:""}</li><li>{facts.expiringSoon.length} item batas tersedianya dalam {facts.expiringSoonWindowDays} hari ke depan</li><li>{facts.expired.length} item batas tersedianya sudah lewat</li><li>{facts.itemsWithoutDate} item tanpa tanggal</li></ul><p className="mt-2">Ini penjelasan, bukan prediksi. AI dapat keliru dan bukan nasihat keamanan pangan resmi.</p></section>;}
export function SurplusExplainer(){
 const [state,setState]=useState<State>({status:"loading-data"});
 useEffect(()=>{const result=loadInventory();
  // eslint-disable-next-line react-hooks/set-state-in-effect -- sinkronisasi LocalStorage setelah mount.
  setState(!result.ok?{status:"storage-unavailable"}:result.items.length===0?{status:"empty"}:{status:"idle",items:result.items});},[]);
 async function explain(items:FoodItem[]){
  setState({status:"requesting",items});
  try{const response=await fetch("/api/assistant/explain",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({items,today:toLocalDateString(new Date())})});const data=(await response.json()) as ExplainResponse;
   setState(data.ok?{status:"done",items,explanation:data.explanation,facts:data.facts,model:data.model}:{status:"error",items,message:data.message});
  }catch{setState({status:"error",items,message:"Tidak dapat menghubungi server FoodLoop. Periksa koneksi lalu coba lagi."});}
 }
 if(state.status==="loading-data")return <p className={muted}>Memuat data inventory…</p>;
 if(state.status==="storage-unavailable")return <p role="alert" className="status-alert">Data inventory di perangkat ini tidak dapat dibaca, sehingga AI tidak dapat dijalankan.</p>;
 if(state.status==="empty")return <div className="space-y-3"><EmptyState title="Belum ada data untuk dijelaskan" message="AI hanya menjelaskan data Inventory Anda. Tambahkan makanan terlebih dahulu."/><p className="text-center text-sm"><Link href="/inventory" className="font-semibold text-[var(--accent)] underline">Buka Inventory</Link></p></div>;
 const busy=state.status==="requesting";
 return <div className="grid items-start gap-5 lg:grid-cols-[.85fr_1.15fr]">
  <div className="surface-card space-y-4"><div><p className="page-eyebrow">AI-POWERED EXPLANATION</p><h2 className="text-lg font-bold">Penjelasan potensi surplus</h2><p className={`mt-2 ${muted}`}>{state.items.length} item dari Inventory dan hasil Waste Insights akan dikirim ke layanan AI melalui server FoodLoop untuk dijelaskan. Angka dihitung oleh FoodLoop, bukan oleh AI.</p></div>
   <div className="rounded-xl bg-[var(--surface-muted)] p-3 text-sm text-[var(--muted)]"><span className="font-semibold text-[var(--foreground)]">Berbasis data Anda.</span> AI menjelaskan fakta yang sudah dihitung aplikasi dan tidak menggantikan pemeriksaan keamanan pangan.</div>
   <button type="button" disabled={busy} onClick={()=>explain(state.items)} className="button-primary w-full">{busy?"Meminta penjelasan…":state.status==="idle"?"Jelaskan potensi surplus":"Jelaskan ulang"}</button>
  </div>
  <div className="space-y-4">
   {busy&&<p role="status" className="surface-card text-sm text-[var(--muted)]">AI sedang menyusun penjelasan…</p>}
   {state.status==="error"&&<div role="alert" className="status-danger"><p>{state.message}</p><p className="mt-1">Inventory dan <Link href="/insights" className="underline">Waste Insights</Link> tetap dapat digunakan tanpa AI.</p></div>}
   {state.status==="done"&&<article className="surface-card space-y-5" aria-labelledby="ai-result-heading"><div><p className="inline-flex rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#9a3412]">✦ Dihasilkan AI · {state.model}</p><h2 id="ai-result-heading" className="mt-3 text-xl font-bold">Ringkasan</h2><p className="mt-2 text-sm leading-6">{state.explanation.summary}</p></div><List title="Fakta dari data Anda" entries={state.explanation.observations}/><List title="Potensi risiko (interpretasi AI)" entries={state.explanation.risks}/><List title="Tindakan yang disarankan" entries={state.explanation.suggestions}/><List title="Keterbatasan" entries={state.explanation.limitations}/><DataUsed facts={state.facts}/></article>}
   {state.status==="idle"&&<div className="surface-card"><p className="text-sm font-semibold">Siap menganalisis</p><p className={`mt-1 ${muted}`}>Tekan tombol untuk meminta penjelasan dari data persediaan Anda.</p></div>}
  </div>
 </div>;
}