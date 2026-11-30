import {Type,Transform} from 'class-transformer';
import {ArrayMaxSize,IsArray,IsBoolean,IsIn,IsInt,IsNumber,IsOptional,IsString,IsUUID,Length,Matches,Max,MaxLength,Min,ValidateNested} from 'class-validator';
const trim=()=>Transform(({value})=>typeof value==='string'?value.trim():value);
export class CodigoEmbalagemDto {
 @trim() @IsString() @Length(1,80) nome:string;
 @trim() @Matches(/^\d{8}$|^\d{12,14}$/) codigo:string;
 @IsInt() @Min(2) @Max(1000000) fator:number;
}
export class BebidaDto {
 @trim() @IsString() @Length(1,160) nome:string;
 @trim() @IsString() @Length(1,120) marca:string;
 @trim() @IsString() @Length(1,160) fabricante:string;
 @trim() @IsString() @Length(1,120) categoria:string;
 @IsOptional() @trim() @IsString() @MaxLength(120) subcategoria?:string;
 @IsInt() @Min(1) @Max(1000000) ml:number;
 @IsIn(['UN']) unidadeMedida:string;
 @IsOptional() @trim() @IsString() @MaxLength(1000) descricao?:string;
 @trim() @Matches(/^\d{8}$|^\d{12,14}$/) codigo:string;
 @IsArray() @ArrayMaxSize(30) @ValidateNested({each:true}) @Type(()=>CodigoEmbalagemDto) embalagens:CodigoEmbalagemDto[];
}
export class PublicarBebidaDto extends BebidaDto {
 @IsBoolean() ativo:boolean;
 @IsOptional() @IsString() @MaxLength(87384) fotoBase64?:string|null;
 @IsOptional() @IsBoolean() fotoAutorizada?:boolean;
 @IsOptional() @IsString() @MaxLength(40) versao?:string;
}
export class RevisarSugestaoDto {
 @IsIn(['APROVADA','REJEITADA']) status:string;
 @IsOptional() @trim() @IsString() @MaxLength(500) motivo?:string;
 @IsOptional() @ValidateNested() @Type(()=>PublicarBebidaDto) bebida?:PublicarBebidaDto;
}
export class PrecoEmbalagemDto {
 @IsUUID() codigoId:string;
 @IsNumber({maxDecimalPlaces:2}) @Min(0.01) @Max(999999999) precoVenda:number;
}
export class ImportarBebidaDto {
 @IsString() @MaxLength(40) versao:string;
 @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(999999999) precoCusto:number;
 @IsNumber({maxDecimalPlaces:2}) @Min(0.01) @Max(999999999) precoVendaVarejo:number;
 @IsInt() @Min(0) @Max(2147483647) estoqueAtual:number;
 @IsInt() @Min(0) @Max(2147483647) estoqueMinimo:number;
 @IsArray() @ArrayMaxSize(30) @ValidateNested({each:true}) @Type(()=>PrecoEmbalagemDto) embalagens:PrecoEmbalagemDto[];
}
export class ClassificacaoDto {
 @IsIn(['MARCA','FABRICANTE','CATEGORIA','SUBCATEGORIA']) tipo:string;
 @trim() @IsString() @Length(1,120) nome:string;
}
