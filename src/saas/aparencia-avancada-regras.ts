import {BadRequestException} from '@nestjs/common';
import {z} from 'zod';
const hex=z.string().regex(/^#[0-9a-fA-F]{6}$/).transform(v=>v.toUpperCase());
const texto=(max:number)=>z.string().trim().max(max).refine(s=>!/[\u0000-\u001f\u007f]/.test(s),'Texto contém caracteres de controle.');
const paleta=z.object({fundo:hex,menu:hex,painel:hex,campo:hex,texto:hex,textoSecundario:hex,borda:hex}).strict();
export const aparenciaSchema=z.object({
 escuro:paleta,claro:paleta,
 nomeExibicao:texto(80),slogan:texto(120),mensagemLogin:texto(180),rodapeDocumento:texto(180),
 fonte:z.enum(['SISTEMA','ARIAL','VERDANA']),tamanhoTexto:z.enum(['COMPACTO','NORMAL','AMPLIADO']),
 densidadeMenu:z.enum(['COMPACTA','CONFORTAVEL']),raio:z.enum(['RETO','SUAVE','ARREDONDADO']),
 estiloPainel:z.enum(['CONTORNO','ELEVADO']),layoutLogin:z.enum(['CENTRAL','LATERAL']),
 cabecalhoDocumento:z.enum(['CENTRAL','ESQUERDA'])
}).strict();
export type Aparencia=z.output<typeof aparenciaSchema>;
export const aparenciaPadrao=():Aparencia=>({
 escuro:{fundo:'#121518',menu:'#191D22',painel:'#20262D',campo:'#252C35',texto:'#EFF3F6',textoSecundario:'#AAB7C3',borda:'#8795A5'},
 claro:{fundo:'#F4F5F7',menu:'#FFFFFF',painel:'#FFFFFF',campo:'#FFFFFF',texto:'#17212B',textoSecundario:'#475569',borda:'#64748B'},
 nomeExibicao:'',slogan:'',mensagemLogin:'',rodapeDocumento:'',fonte:'SISTEMA',tamanhoTexto:'NORMAL',densidadeMenu:'CONFORTAVEL',raio:'SUAVE',estiloPainel:'CONTORNO',layoutLogin:'LATERAL',cabecalhoDocumento:'CENTRAL'
});
function luminancia(c:string){return [1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[0.2126,0.7152,0.0722][i],0);}
export function contraste(a:string,b:string){const x=luminancia(a),y=luminancia(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)}
export function validarAparencia(raw:unknown):Aparencia{
 const p=aparenciaSchema.safeParse(raw);if(!p.success)throw new BadRequestException('Configuração avançada de aparência inválida.');
 for(const modo of ['escuro','claro'] as const){
  const t=p.data[modo];
  for(const campo of ['fundo','menu','painel','campo'] as const){
   if(contraste(t.texto,t[campo])<4.5||contraste(t.textoSecundario,t[campo])<4.5)throw new BadRequestException('Contraste insuficiente no tema '+modo+' para '+campo+'. Use pelo menos 4,5:1.');
  }
  if(contraste(t.borda,t.campo)<3)throw new BadRequestException('Borda de campos sem contraste suficiente no tema '+modo+'.');
 }
 return p.data;
}
export const configAparenciaSchema=z.object({corPrincipal:hex,corSecundaria:hex,tema:z.enum(['ESCURO','CLARO']),aparencia:aparenciaSchema}).strict();
export const rascunhoSchema=z.object({baseRevisao:z.number().int().min(0).max(2147483646),token:z.string().uuid().nullable(),configuracao:configAparenciaSchema}).strict();
export const publicarSchema=z.object({token:z.string().uuid(),baseRevisao:z.number().int().min(0).max(2147483646)}).strict();
export function prepararRascunho(raw:unknown){const r=rascunhoSchema.safeParse(raw);if(!r.success)throw new BadRequestException('Rascunho inválido.');return {...r.data,configuracao:{...r.data.configuracao,aparencia:validarAparencia(r.data.configuracao.aparencia)}};}
export function prepararPublicacao(raw:unknown){const r=publicarSchema.safeParse(raw);if(!r.success)throw new BadRequestException('Publicação inválida.');return r.data;}
