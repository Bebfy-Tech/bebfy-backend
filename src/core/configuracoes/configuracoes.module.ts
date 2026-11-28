import { LogoComprovanteController } from './logo-comprovante.controller';
import { ExperienciaController } from './experiencia.controller';
import {ExportacaoService} from './exportacao.service';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ConfiguracoesController } from './configuracoes.controller';
import { ConfiguracoesService } from './configuracoes.service';
@Module({imports:[PrismaModule],controllers:[ConfiguracoesController,ExperienciaController,LogoComprovanteController],providers:[ConfiguracoesService,ExportacaoService]})
export class ConfiguracoesModule{}
