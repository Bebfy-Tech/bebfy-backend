import {Module} from '@nestjs/common';
import {PrismaModule} from '../core/prisma/prisma.module';
import {ComodatoService} from './comodato.service';
import {ComodatoController} from './comodato.controller';
@Module({imports:[PrismaModule],controllers:[ComodatoController],providers:[ComodatoService]})
export class ComodatoModule{}
