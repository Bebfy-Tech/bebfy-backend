import {Module} from '@nestjs/common';
import {PrismaModule} from '../core/prisma/prisma.module';
import {ComercialController} from './comercial.controller';
import {ComercialService} from './comercial.service';
@Module({imports:[PrismaModule],controllers:[ComercialController],providers:[ComercialService],exports:[ComercialService]})
export class ComercialModule {}
