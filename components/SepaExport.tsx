"use client";
import { useState } from "react";
import { batchSepa,sepaFile, type Debit } from "@/lib/sepa";
export function SepaExport() {
  const [basket,collect]=useState<{fee:Debit;fields:Record<string,string>}[]>([]);
  const [items, set] = useState<Debit[]>(),
    [msg, show] = useState("");
  return (
    <section className="club-panel">
      <h2>SEPA-Lastschriften</h2>
      <p>
        Deutsche Konten · Mandat und Einreichungsfrist bei der Bank prüfen.
        Bankdaten bleiben im Browser.
      </p>
      <button
        onClick={async () => {
          const r = await fetch("/api/admin/sepa");
          if (r.ok) set(await r.json());
          else show("Beiträge nicht verfügbar.");
        }}
      >
        Offene Beiträge laden
      </button>
      {items &&
        (!items.length ? (
          <p>Keine offenen Beiträge.</p>
        ) : (
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                const form = e.currentTarget,
                  fields = Object.fromEntries(new FormData(form)) as Record<
                    string,
                    string
                  >;
                const fee = items.find((i) => i.id === fields.fee)!;
                sepaFile(fee,fields);
                const all=[...basket,{fee,fields}];
                const xml=batchSepa(all);
                if((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="add"){
                collect(all);form.reset();for(const k of ["creditor","creditorId","creditorIban","due"])(form.elements.namedItem(k) as HTMLInputElement).value=fields[k];
                show("Für die Sammeldatei vorgemerkt.");return;
                }
                collect([]);
                const a = document.createElement("a");
                a.href = URL.createObjectURL(
                  new Blob([xml], { type: "application/xml" }),
                );
                a.download = "Beitrag-" + fee.year + "-" + fee.id + ".xml";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 10000);
                form.reset();
                show(
                  "XML erstellt. Bitte vor Einreichung im Bankprogramm prüfen.",
                );
              } catch (err) {
                show((err as Error).message);
              }
            }}
          >
            <label>
              Beitrag
              <select name="fee" required defaultValue="">
                <option disabled value="">
                  Auswählen
                </option>
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {i.number} · {i.year} ·{" "}
                    {(i.cents / 100).toFixed(2)} €
                  </option>
                ))}
              </select>
            </label>
            {Object.entries({
              creditor: "Vereinsname",
              creditorId: "Gläubiger-ID",
              creditorIban: "Vereins-IBAN",
              debtor: "Kontoinhaber",
              iban: "Mitglieds-IBAN",
              mandate: "Mandatsreferenz",
              signed: "Mandatsdatum",
              due: "Einzug am",
            }).map(([name, label]) => (
              <label key={name}>
                {label}
                <input
                  required
                  name={name}
                  maxLength={70}
                  type={["signed", "due"].includes(name) ? "date" : "text"}
                />
              </label>
            ))}
            <label>
              Folge
              <select name="sequence">
                <option value="RCUR">Wiederkehrend</option>
                <option value="OOFF">Einmalig</option>
                <option value="FRST">Erstmalig</option>
                <option value="FNAL">Letztmalig</option>
              </select>
            </label>
            <label>
              <input type="checkbox" required /> Gültiges Mandat und Betrag
              geprüft
            </label>
            <button value="add">Zur Sammeldatei hinzufügen</button>
            <button value="download">Mit aktuellem Beitrag herunterladen ({basket.length+1})</button>
          </form>
        ))}
      {basket.length>0&&<><p>Vorgemerkt: {basket.map(x=>x.fee.name).join(", ")}</p><button type="button" onClick={()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([batchSepa(basket)],{type:"application/xml"}));a.download="Vereinsbeitraege.xml";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);collect([]);show("XML erstellt. Bitte im Bankprogramm prüfen.")}}>Nur vorgemerkte Beiträge herunterladen</button><button type="button" onClick={()=>{collect([]);show("")}}>Auswahl leeren</button></>}
      <p role="status">{msg}</p>
    </section>
  );
}
