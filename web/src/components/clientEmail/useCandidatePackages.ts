import { useState } from "react";
import type { Schemas } from "../../api/client";
import type { Shortlisted } from "./Shortlist";

/** spaced: words, a space apart from those either side of the cursor (dictated). */
export type Insertion = { id: number; html: string; managed?: boolean; removeIds?:string[]; order?:string[]; spaced?: boolean };
export const hasCandidateDetails = (html: string) => html.includes('data-candidate-summary="true"');

/** The candidate sections HyPlug puts in (a new one below the last at each insert, 1.228.1), kept in step with who is chosen, the rest of the writer's message as it is. */
export function useCandidatePackages(initial: Shortlisted[] = []) {
 const [people,setPeople]=useState(initial);
 const [inserting,setInserting]=useState<Insertion>();
 const [notice,setNotice]=useState("");
 const clear = () => {setNotice("Insert again for a table with the refreshed details: it goes below the one in the message.");};
 const change = (next: Shortlisted[]) => {
  const removed=people.filter((p)=>!next.some((n)=>n.candidateId===p.candidateId)).map((p)=>p.candidateId);
  const order=next.map((p)=>p.candidateId);
  if(JSON.stringify(order)!==JSON.stringify(people.map((p)=>p.candidateId))) {
   setInserting((v)=>({id:(v?.id ?? 0)+1,html:"",managed:true,removeIds:removed,order}));
   setNotice("Selection updated. Insert to put them in the message (a new table goes below any already there).");
  }
  setPeople(next);
 };
 const insert = (html:string,snapshot:Shortlisted[]) => {
  setPeople(snapshot);setNotice("");
  setInserting((v)=>({id:(v?.id ?? 0)+1,html:`<div data-candidate-summary="true">${html}</div>`,managed:true}));
 };
 const references=(html:string):Schemas["EmailCandidate"][]=>people.map((p)=>({candidateId:p.candidateId,...(p.applicationId?{applicationId:p.applicationId}:{}),...(hasCandidateDetails(html)?{
  ...(p.candidateVersion!==undefined?{candidateVersion:p.candidateVersion}:{}),...(p.compensationVersion!==undefined?{compensationVersion:p.compensationVersion}:{})
 }: {})}));
 const insertLoose=(html:string,spaced=false)=>{setInserting((v)=>({id:(v?.id ?? 0)+1,html,...(spaced?{spaced}:{})}));};
 return {people,change,insert,clear,inserting,notice,references,insertLoose};
}
