import {Type,Transform} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsBoolean,IsIn,IsInt,IsOptional,IsString,Length,Matches,Max,MaxLength,Min,ValidateNested} from 'class-validator';
const trim=()=>Transform(({value})=>typeof value==='string'?value.trim():value);
export const PERMISSOES_DEPOSITO=['CONSULTAR','CUSTO','SOLICITAR','APROVAR','SEPARAR','DESPACHAR','RECEBER','DIVERGENCIA','CANCELAR','VENDER','COMPRAR','AJUSTAR'] as const;
export class DepositoDto{
 @trim() @Matches(/^[A-Za-z0-9_-]{1,30}$/) codigo:string;
 @trim() @IsString() @Length(1,120) nome:string;
 @IsOptional() @trim() @IsString() @MaxLength(300) endereco?:string;
 @IsOptional() @trim() @IsString() @MaxLength(120) responsavel?:string;
 @IsBoolean() ativo:boolean;
 @IsBoolean() permiteVenda:boolean;
 @IsBoolean() permiteCompra:boolean;
}
export class AcessoDepositoDto{
 @IsArray() @ArrayMaxSize(12) @ArrayUnique() @IsIn(PERMISSOES_DEPOSITO,{each:true}) permissoes:string[];
}
export class ItemTransferenciaDto{
 @IsInt() @Min(1) produtoId:number;
 @IsInt() @Min(1) @Max(2147483647) quantidade:number;
}
export class CriarTransferenciaDto{
 @IsString() @Length(1,80) origemId:string;
 @IsString() @Length(1,80) destinoId:string;
 @IsOptional() @trim() @IsString() @MaxLength(500) observacao?:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({each:true}) @Type(()=>ItemTransferenciaDto) itens:ItemTransferenciaDto[];
}
export class AcaoTransferenciaDto{
 @IsIn(['APROVAR','SEPARAR','DESPACHAR','RECEBER','DIVERGENCIA','CANCELAR']) acao:string;
 @IsString() @Length(1,40) versao:string;
 @IsOptional() @trim() @IsString() @MaxLength(500) motivo?:string;
 @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({each:true}) @Type(()=>ItemTransferenciaDto) itens?:ItemTransferenciaDto[];
}
