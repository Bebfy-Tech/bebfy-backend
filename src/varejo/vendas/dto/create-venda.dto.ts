import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  ArrayMaxSize,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  Min,
  Max,
  ArrayMinSize,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { FormaPagamento, TipoEntrega } from '@prisma/client';

export class CreateItemVendaDto {
  @IsInt()
  @Min(1)
  @IsNotEmpty({ message: 'O ID do produto é obrigatório.' })
  produtoId: number;

  @IsInt()
  @IsNotEmpty({ message: 'A quantidade é obrigatória.' })
  @IsPositive()
  quantidade: number;

  @IsNumber({maxDecimalPlaces:2}, { message: 'O preço unitário deve ser um número.' })
  @IsNotEmpty({ message: 'O preço unitário é obrigatório.' })
  @Min(0)
  precoUnitario: number;

  @IsOptional()
  @IsBoolean({ message: 'isFardo deve ser verdadeiro ou falso.' })
  isFardo?: boolean;

  @IsOptional() @IsUUID('4') embalagemId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(2147483647) fatorConversaoEsperado?: number;
}

export class CreatePagamentoVendaDto {
  @IsEnum(FormaPagamento, { message: 'Forma de pagamento inválida.' })
  @IsNotEmpty({ message: 'A forma de pagamento é obrigatória.' })
  formaPagamento: FormaPagamento;

  @IsNumber({maxDecimalPlaces:2}, { message: 'O valor do pagamento deve ser um número.' })
  @IsNotEmpty({ message: 'O valor do pagamento é obrigatório.' })
  @IsPositive()
  valor: number;

  @IsOptional()
  @IsNumber({maxDecimalPlaces:2}, { message: 'O troco deve ser um número.' })
  @Min(0)
  troco?: number;
  @IsOptional() @IsString() formaCadastroId?:string;
  @IsOptional() @IsInt() @Min(1) @Max(24) parcelas?:number;
}

export class DevolucaoCascoDto {
 @IsOptional() @IsInt() @Min(1) tipoVasilhameId?:number|null;
 @IsInt() @Min(1) quantidade:number;
}
export class CreateVendaDto {
  @IsOptional() @IsUUID('4') chaveOperacao?:string;
  @IsString({ message: 'O ID do caixa deve ser um texto/UUID.' })
  @IsNotEmpty({ message: 'O ID do caixa é obrigatório.' })
  caixaId: string;

  @IsString({ message: 'O ID do funcionário deve ser um texto/UUID.' })
  @IsNotEmpty({ message: 'O ID do funcionário é obrigatório.' })
  funcionarioId: string;

  @IsString({ message: 'O ID do cliente deve ser um texto/UUID.' })
  @IsOptional()
  clienteId?: string;

  @IsNumber({maxDecimalPlaces:2}, { message: 'O valor do desconto deve ser um número.' })
  @IsOptional()
  @Min(0)
  desconto?: number;

  @IsEnum(TipoEntrega, { message: 'Tipo de entrega inválido.' })
  @IsOptional()
  tipoEntrega?: TipoEntrega;

  @IsNumber({maxDecimalPlaces:2}, { message: 'A taxa de entrega deve ser um número.' })
  @IsOptional()
  @Min(0)
  taxaEntrega?: number;

  @IsString({ message: 'O endereço de entrega deve ser um texto.' })
  @IsOptional()
  enderecoEntrega?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  cascosDevolvidos?: number;

  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({each:true}) @Type(()=>DevolucaoCascoDto)
  devolucoesCascos?:DevolucaoCascoDto[];

  @IsArray({ message: 'Os itens devem ser uma lista.' })
  @ValidateNested({ each: true })
  @Type(() => CreateItemVendaDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  itens: CreateItemVendaDto[];

  @IsArray({ message: 'Os pagamentos devem ser uma lista.' })
  @ValidateNested({ each: true })
  @Type(() => CreatePagamentoVendaDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  pagamentos: CreatePagamentoVendaDto[];
}