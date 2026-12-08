// Use router metadata rather than the actual URL, which can contain documents,
// identifiers or user-controlled strings. Never log request payloads or exception stacks.
export function rotaSegura(req:{route?:{path?:unknown}}):string{
 const template=req.route?.path;
 return typeof template==='string'&&template.length<=200&&/^\/[a-zA-Z0-9_/:.-]*$/.test(template)?template:'[rota não identificada]';
}
export function resumoErroHttp(req:{method?:unknown;route?:{path?:unknown}},status:number):string {
 const metodo=typeof req.method==='string'&&['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method)?req.method:'HTTP';
 return metodo+' '+rotaSegura(req)+' - Status '+(Number.isInteger(status)&&status>=100&&status<=599?status:500);
}
