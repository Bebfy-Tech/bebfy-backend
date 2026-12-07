import { CentralRelatoriosService } from './central-relatorios.service';
import { Module } from '@nestjs/common';
import { RelatoriosService } from './relatorios.service';
import { RelatoriosController } from './relatorios.controller';
import { PrismaModule } from '../core/prisma/prisma.module';

import {BiGerencialService} from './bi-gerencial.service';
import {BiGerencialController} from './bi-gerencial.controller';
@Module({
  imports: [PrismaModule],
  controllers: [RelatoriosController,BiGerencialController],
  providers: [RelatoriosService, CentralRelatoriosService,BiGerencialService],
  exports: [RelatoriosService],
})
export class RelatoriosModule {}