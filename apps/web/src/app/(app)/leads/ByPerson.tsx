"use client";
// Leads → By person: every lead under its owner's name, most urgent first. The colours and "With Mika" filter here,
// without another trip to the server.
import { useState } from "react";
import type { LeadColour, LeadTag } from "@rakancode/core";
import { LEAD_COLOURS, LEAD_STATUS, LeadDot, LeadTagChip } from "@/components/LeadStatus";

export interface PersonLead { id: string; name: string; stage: string; colour: LeadColour; tag: LeadTag; why: string }
export interface PersonLeads { id: string; name: string; note: string; photo: string | null; leads: PersonLead[] }
type Filter = LeadColour | "mika" | null;

const FIRST = 10;
const matches = (l: PersonLead, f: Filter) => !f || l.colour === f || (f === "mika" && l.tag === "mika");
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

function Person({ p, filter, startOpen }: { p: PersonLeads; filter: Filter; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [all, setAll] = useState(false);
  const leads = p.leads.filter((l) => matches(l, filter));
  if (!leads.length) return null;
  const shown = all ? leads : leads.slice(0, FIRST);
  return (
    <section className="card lp" aria-label={`Leads of ${p.name}`}>
      <button type="button" className="lp-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {p.photo ? <img src={p.photo} alt="" width={38} height={38} style={{ borderRadius: "50%", objectFit: "cover", flex: "none" }} /> : <span className="lp-av" aria-hidden="true">{initials(p.name)}</span>}
        <span className="lp-who"><strong>{p.name}</strong><span className="muted">{p.note}</span></span>
        <span className="lp-tally">
          {LEAD_COLOURS.map((c) => ({ c, n: p.leads.filter((l) => l.colour === c).length })).filter((x) => x.n).map(({ c, n }) => (
            <span key={c}><LeadDot colour={c} size={20} named />{n}</span>
          ))}
        </span>
        <span className="muted lp-total">{p.leads.length} lead{p.leads.length === 1 ? "" : "s"}</span>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={open ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} /></svg>
      </button>
      {open ? shown.map((l) => (
        <a key={l.id} href={`/leads/${l.id}`} className="lp-row">
          <span className="lp-status"><LeadDot colour={l.colour} size={22} /><span>{LEAD_STATUS[l.colour].label}</span></span>
          <span className="lp-lead"><span className="lp-name"><strong>{l.name}</strong><LeadTagChip tag={l.tag} /></span><span className="muted">{l.stage}</span></span>
          <span className="lp-why">{l.why}</span>
        </a>
      )) : null}
      {open && leads.length > shown.length ? <button type="button" className="lp-more" onClick={() => setAll(true)}>Show all {leads.length}</button> : null}
    </section>
  );
}

export function ByPerson({ people, only }: { people: PersonLeads[]; only: string | null }) {
  const [filter, setFilter] = useState<Filter>(null);
  const every = people.flatMap((p) => p.leads);
  const count = (f: Filter) => every.filter((l) => matches(l, f)).length;
  const toggle = (f: Filter) => setFilter(filter === f ? null : f);
  if (!every.length) return <p className="card muted" style={{ margin: 0 }}>No leads here yet.</p>;
  return (
    <>
      <div className="lc-filters">
        {LEAD_COLOURS.map((c) => (
          <button key={c} type="button" aria-pressed={filter === c} onClick={() => toggle(c)}>
            <LeadDot colour={c} size={26} /><span><strong>{count(c)}</strong><span>{LEAD_STATUS[c].label}</span></span>
          </button>
        ))}
      </div>
      <button type="button" className="lc-mika" aria-pressed={filter === "mika"} onClick={() => toggle("mika")}>
        <strong>With Mika: {count("mika")}</strong><span>Mika is replying, no action needed now</span>
      </button>
      {filter && !count(filter) ? <p className="card muted" style={{ margin: 0 }}>No leads with this status right now.</p> : null}
      {people.map((p) => <Person key={p.id} p={p} filter={filter} startOpen={!only || only === p.id} />)}
    </>
  );
}
