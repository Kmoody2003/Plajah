// A small pack can be served by a range-capable CDN or a plain static host.
// Serialize cold reads so a 200 response is reused by all queued requests.
export class StrataPack {
  private whole?: Uint8Array;
  private tail = Promise.resolve();
  private controller = new AbortController();
  bytesReceived = 0;
  constructor(private url:string, private size:number, private request:typeof fetch = fetch.bind(globalThis)) {}
  read(offset:number, count:number):Promise<Uint8Array> {
    const task = this.tail.then(async()=>{
      if(this.controller.signal.aborted) throw Error('Disposed pack');
      if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(count)||offset<0||count<=0||offset+count>this.size)
        throw RangeError('Invalid geometry range');
      const end=offset+count-1;
      if(this.whole) return this.whole.subarray(offset,end+1);
      const timer=AbortSignal.timeout(8000);
      const response=await this.request(this.url,{headers:{Range:'bytes='+offset+'-'+end},
        signal:AbortSignal.any([this.controller.signal,timer])});
      if(response.status!==200 && response.status!==206) throw Error('Geometry HTTP '+response.status);
      if(response.status===206 && response.headers.get('content-range')!=='bytes '+offset+'-'+end+'/'+this.size)
        throw Error('Mismatched geometry range');
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(this.controller.signal.aborted)throw Error('Disposed pack');
      this.bytesReceived+=bytes.length;
      if(bytes.length!==(response.status===206?count:this.size))throw Error('Incomplete geometry');
      if(response.status===206)return bytes;
      this.whole=bytes;
      return bytes.subarray(offset,end+1);
    });
    this.tail=task.then(()=>{},()=>{});
    return task;
  }
  dispose(){this.controller.abort();this.whole=undefined;}
}
