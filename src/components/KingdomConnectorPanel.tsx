import React, {useEffect,useRef,useState} from 'react';
import {CONNECTOR_PATH,type ConnectorContract} from '../api/kingdomConnector';

export function KingdomConnectorPanel({available}:{available:boolean}) {
  const [record,setRecord]=useState<ConnectorContract|null>(null);
  const [state,setState]=useState('Not checked');
  const [busy,setBusy]=useState(false);
  const generation=useRef(0);
  const inFlight=useRef<AbortController|null>(null);
  const refresh=async()=>{
    if(!available || inFlight.current) return;
    const current=++generation.current;
    const controller=new AbortController();
    inFlight.current=controller;
    setRecord(null);
    setBusy(true);
    setState('Reading Kingdom connector contract');
    const timer=setTimeout(()=>controller.abort(),12000);
    try{
      const res=await fetch('/api/v1/kingdom'+CONNECTOR_PATH,{cache:'no-store',signal:controller.signal});
      if(generation.current!==current)return;
      if(res.status===404){setState('Unsupported by connected Kingdom');return;}
      if(!res.ok)throw Error('Connector contract unavailable');
      const result=await res.json() as ConnectorContract;
      if(generation.current!==current)return;
      if(result.contract!=='kingdom-mcp-local-v1'||result.clientConnection!=='unknown'||result.browserControl!==false||result.remoteHttp!==false||!Array.isArray(result.readTools)||!Array.isArray(result.optionalTaskTools))throw Error('Connector contract not recognized');
      setRecord(result);
      setState('Contract reported by Kingdom');
    }catch{if(generation.current===current)setState('Connector status unavailable');}
    finally{clearTimeout(timer);if(generation.current===current){inFlight.current=null;setBusy(false);}}
  };
  useEffect(()=>{
    setRecord(null);setBusy(false);setState(available?'Not checked':'Unavailable');
    if(available)void refresh();
    const poll=setInterval(()=>{if(available)void refresh();},30000);
    return()=>{generation.current++;inFlight.current?.abort();inFlight.current=null;clearInterval(poll);};
  },[available]);
  const visible=available?record:null;
  return <section aria-label="Kingdom connector" className="rounded-xl border border-slate-700 p-3 space-y-2">
    <div className="flex items-center justify-between gap-2">
      <h4 className="font-semibold">Kingdom MCP connector</h4>
      <button type="button" onClick={()=>void refresh()} disabled={!available||busy} className="rounded border border-slate-600 px-3 py-2 text-xs disabled:opacity-50">Check connector</button>
    </div>
    <p role="status" className="text-xs text-slate-300">{available?state:'Connect the local Kingdom proxy first.'}</p>
    {visible&&<dl className="text-sm grid gap-2 sm:grid-cols-2">
      <div><dt className="text-xs text-slate-400">Transport contract</dt><dd>Local stdio</dd></div>
      <div><dt className="text-xs text-slate-400">External client pairing</dt><dd>Unknown — not verified</dd></div>
      <div><dt className="text-xs text-slate-400">Read tools advertised</dt><dd>{visible.readTools.join(', ')||'None returned'}</dd></div>
      <div><dt className="text-xs text-slate-400">Optional task admission</dt><dd>{visible.optionalTaskTools.join(', ')||'None returned'} — enablement unknown</dd></div>
    </dl>}
    <p className="text-xs text-slate-400">Browser control, remote desktop input and remote MCP transport are not implemented by this contract. No external client is connected or granted permission by this check. Owner approval remains in Kingdom.</p>
  </section>;
}
