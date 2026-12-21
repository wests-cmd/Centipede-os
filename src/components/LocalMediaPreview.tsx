import React,{useEffect,useState} from 'react';
import {loadHomeMedia,MEDIA_CHANGED} from '../platform/homeMedia';
export function LocalMediaPreview(){
  const [url,setUrl]=useState<string|null>(null);
  const [message,setMessage]=useState('No custom background saved');
  useEffect(()=>{
    let disposed=false;let generation=0;let current:string|null=null;
    const read=async()=>{
      const id=++generation;
      try{
        const value=await loadHomeMedia();
        if(disposed||id!==generation)return;
        if(current)URL.revokeObjectURL(current);
        current=value?URL.createObjectURL(value.poster):null;
        setUrl(current);setMessage('No custom background saved');
      }catch{
        if(disposed||id!==generation)return;
        if(current)URL.revokeObjectURL(current);current=null;setUrl(null);setMessage('Saved preview unavailable');
      }
    };
    void read();window.addEventListener(MEDIA_CHANGED,read);
    return()=>{disposed=true;window.removeEventListener(MEDIA_CHANGED,read);if(current)URL.revokeObjectURL(current);};
  },[]);
  return url?<img src={url} alt="" className="absolute inset-0 h-full w-full object-contain" onError={()=>{setUrl(null);setMessage('Saved preview unavailable');}}/>:<span className="absolute inset-0 grid place-items-center px-2 text-center text-xs text-slate-300">{message}</span>;
}
