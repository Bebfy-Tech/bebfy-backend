import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export class EmbalagemDto {
  @IsString() @MaxLength(80) @Matches(/\S/)
  nome: string;

  @IsOptional() @IsString() @MaxLength(64) @Matches(/^\S+$/)
  codigoBarras?: string | null;

  @IsInt() @Min(1) @Max(2147483647)
  fatorConversao: number;

  @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(999999999999.99)
  precoVenda: number;

  @IsOptional() @IsInt() @Min(1) @Max(2147483647)
  pesoGramas?: number | null;

  @IsOptional() @IsInt() @Min(1) @Max(2147483647)
  larguraMm?: number | null;

  @IsOptional() @IsInt() @Min(1) @Max(2147483647)
  alturaMm?: number | null;

  @IsOptional() @IsInt() @Min(1) @Max(2147483647)
  comprimentoMm?: number | null;

  @IsBoolean()
  ativo: boolean;
}
