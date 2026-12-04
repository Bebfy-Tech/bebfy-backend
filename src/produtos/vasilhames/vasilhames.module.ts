import { Module } from '@nestjs/common';
import { VasilhamesService } from './vasilhames.service';
import { VasilhamesController } from './vasilhames.controller';
import { PrismaModule } from '../../core/prisma/prisma.module';

import {RetornaveisGerencialService} from './retornaveis-gerencial.service';
@Module({
  imports: [PrismaModule],
  controllers: [VasilhamesController],
  providers: [VasilhamesService,RetornaveisGerencialService],
  exports: [VasilhamesService],
})
export class VasilhamesModule {}