export function validIban(iban: string) {
  if (!/^DE\d{20}$/.test(iban)) return false;
  return (
    [...(iban.slice(4) + "1314" + iban.slice(2, 4))].reduce(
      (r, d) => (10 * r + Number(d)) % 97,
      0,
    ) === 1
  );
}
const xml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
export type Debit = {
  id: string;
  year: number;
  cents: number;
  name: string;
  number: string | null;
};
export function sepaFile(fee: Debit, fields: Record<string, string>) {
  const {
    creditor,
    creditorId,
    creditorIban,
    iban,
    mandate,
    signed,
    due,
    debtor,
    sequence,
  } = fields;
  if (
    !validIban(iban) ||
    !validIban(creditorIban) ||
    !/^DE\d{2}[A-Z0-9]{3}\d{11}$/.test(creditorId) ||
    !/^[-A-Za-z0-9+. ]{1,35}$/.test(mandate) ||
    !["OOFF", "RCUR", "FRST", "FNAL"].includes(sequence)
  )
    throw Error(
      "Bitte deutsche IBANs, Gläubiger-ID und Mandatsangaben prüfen.",
    );
  const today = new Date().toISOString().slice(0, 10);
  if (
    ![signed, due].every(
      (d) =>
        /^\d{4}-\d{2}-\d{2}$/.test(d) &&
        Number.isFinite(Date.parse(d)) &&
        new Date(d).toISOString().startsWith(d),
    ) ||
    signed > today ||
    due <= today ||
    !debtor.trim() ||
    !creditor.trim() ||
    !Number.isSafeInteger(fee.cents) ||
    fee.cents <= 0
  )
    throw Error("Bitte Datum, Betrag und Kontoinhaber prüfen.");
  const amount = (fee.cents / 100).toFixed(2),
    id = crypto.randomUUID().replaceAll("-", ""),
    agent = "<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>";
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.08"><CstmrDrctDbtInitn>
<GrpHdr><MsgId>${id}</MsgId><CreDtTm>${new Date().toISOString().slice(0, 19)}</CreDtTm><NbOfTxs>1</NbOfTxs><CtrlSum>${amount}</CtrlSum><InitgPty><Nm>${xml(creditor)}</Nm></InitgPty></GrpHdr>
<PmtInf><PmtInfId>${id}</PmtInfId><PmtMtd>DD</PmtMtd><NbOfTxs>1</NbOfTxs><CtrlSum>${amount}</CtrlSum>
<PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>${sequence}</SeqTp></PmtTpInf>
<ReqdColltnDt>${due}</ReqdColltnDt><Cdtr><Nm>${xml(creditor)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${creditorIban}</IBAN></Id></CdtrAcct><CdtrAgt>${agent}</CdtrAgt><ChrgBr>SLEV</ChrgBr>
<CdtrSchmeId><Id><PrvtId><Othr><Id>${creditorId}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>
<DrctDbtTxInf><PmtId><EndToEndId>${xml(fee.id)}</EndToEndId></PmtId><InstdAmt Ccy="EUR">${amount}</InstdAmt><DrctDbtTx><MndtRltdInf><MndtId>${xml(mandate)}</MndtId><DtOfSgntr>${signed}</DtOfSgntr></MndtRltdInf></DrctDbtTx>
<DbtrAgt>${agent}</DbtrAgt><Dbtr><Nm>${xml(debtor)}</Nm></Dbtr><DbtrAcct><Id><IBAN>${iban}</IBAN></Id></DbtrAcct><RmtInf><Ustrd>Mitgliedsbeitrag ${fee.year}</Ustrd></RmtInf></DrctDbtTxInf></PmtInf></CstmrDrctDbtInitn></Document>`;
}

export function batchSepa(
  items: { fee: Debit; fields: Record<string, string> }[],
) {
  if (
    !items.length ||
    new Set(items.map((x) => x.fee.id)).size !== items.length
  )
    throw Error("Jeden Beitrag nur einmal auswählen.");
  const first = items[0].fields;
  if (
    items.some(({ fields: f }) =>
      ["creditor", "creditorId", "creditorIban"].some((k) => f[k] !== first[k]),
    )
  )
    throw Error("Vereinsdaten müssen übereinstimmen.");
  const docs = items.map(({ fee, fields }) => sepaFile(fee, fields));
  const sum = items.reduce((a, x) => a + x.fee.cents, 0);
  const header = docs[0]
    .split("<PmtInf>")[0]
    .replace("<NbOfTxs>1</NbOfTxs>", "<NbOfTxs>" + items.length + "</NbOfTxs>")
    .replace(
      /<CtrlSum>.*?<\/CtrlSum>/,
      "<CtrlSum>" + (sum / 100).toFixed(2) + "</CtrlSum>",
    );
  return (
    header +
    docs
      .map((d) => d.slice(d.indexOf("<PmtInf>"), d.indexOf("</PmtInf>") + "</PmtInf>".length))
      .join("") +
    "</CstmrDrctDbtInitn></Document>"
  );
}
