import { MovimentosFinanceirosService } from './movimentos-financeiros.service';
import { MovimentosFinanceirosController } from './movimentos-financeiros.controller';
import { CadastrosFinanceirosService } from './cadastros-financeiros.service';
import { CadastrosFinanceirosController } from './cadastros-financeiros.controller';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../core/prisma/prisma.module';
import { FinanceiroController } from './financeiro.controller';
import { FinanceiroService } from './financeiro.service';

import {FinanceiroAvancadoController} from './financeiro-avancado.controller';
import {FinanceiroAvancadoService} from './financeiro-avancado.service';
@Module({
  imports: [PrismaModule],
  controllers: [FinanceiroAvancadoController, FinanceiroController, CadastrosFinanceirosController, MovimentosFinanceirosController],
  providers: [FinanceiroAvancadoService, FinanceiroService, CadastrosFinanceirosService, MovimentosFinanceirosService],
})
export class FinanceiroModule {}
