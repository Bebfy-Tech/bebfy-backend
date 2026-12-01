import {Module} from '@nestjs/common';
import {PrismaModule} from '../core/prisma/prisma.module';
import {ComercialController} from './comercial.controller';
import {ComercialService} from './comercial.service';
import {PedidosController} from './pedidos.controller';
import {PedidosService} from './pedidos.service';
import {ReservasExpiracaoService} from './reservas-expiracao.service';
@Module({imports:[PrismaModule],controllers:[ComercialController,PedidosController],providers:[ComercialService,PedidosService,ReservasExpiracaoService],exports:[ComercialService]})
export class ComercialModule {}
