import {Type,Transform} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsIn,IsInt,IsNumber,IsOptional,IsString,Length,Matches,Max,Min,ValidateNested} from 'class-validator';

export const camposMassa=['precoVendaVarejo','precoVendaAtacado','precoCusto','estoqueMinimo','qtdAtacadoMinima'] as const;
export type CampoMassa=typeof camposMassa[number];
export class EditarProdutosMassaDto {
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique() @IsInt({each:true}) @Min(1,{each:true}) ids:number[];
 @IsIn(camposMassa) campo:CampoMassa;
 @IsIn(['DEFINIR','VALOR','PERCENTUAL']) modo:'DEFINIR'|'VALOR'|'PERCENTUAL';
 @IsNumber({maxDecimalPlaces:2}) @Min(-999999999) @Max(999999999) valor:number;
 @IsOptional() @Matches(/^[a-f0-9]{64}$/) confirmacao?:string;
}
export class ProdutoMassaLinhaDto {
 @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @Length(1,160) nome:string;
 @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @Length(1,64) codigoBarras:string;
 @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(999999999) precoVendaVarejo:number;
 @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(999999999) precoCusto:number;
}
export class CriarProdutosMassaDto {
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({each:true}) @Type(()=>ProdutoMassaLinhaDto) linhas:ProdutoMassaLinhaDto[];
 @IsOptional() @Matches(/^[a-f0-9]{64}$/) confirmacao?:string;
}
