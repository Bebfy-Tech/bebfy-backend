import {Module} from '@nestjs/common';
import {PrismaModule} from '../core/prisma/prisma.module';
import {ComercialController} from './comercial.controller';
import {ComercialService} from './comercial.service';
import {PedidosController} from './pedidos.controller';
import {PedidosService} from './pedidos.service';
import {ReservasExpiracaoService} from './reservas-expiracao.service';
import {OperacaoAtacadoController} from './operacao.controller';
import {OperacaoAtacadoService} from './operacao.service';
@Module({imports:[PrismaModule],controllers:[ComercialController,PedidosController,OperacaoAtacadoController],providers:[ComercialService,PedidosService,ReservasExpiracaoService,OperacaoAtacadoService],exports:[ComercialService]})
export class ComercialModule {}
