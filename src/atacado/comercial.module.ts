import {Module} from '@nestjs/common';
import {PrismaModule} from '../core/prisma/prisma.module';
import {ComercialController} from './comercial.controller';
import {ComercialService} from './comercial.service';
import {PedidosController} from './pedidos.controller';
import {PedidosService} from './pedidos.service';
import {ReservasExpiracaoService} from './reservas-expiracao.service';
import {OperacaoAtacadoController} from './operacao.controller';
import {OperacaoAtacadoService} from './operacao.service';
import {FrotaAtacadoController} from './frota.controller';
import {FrotaAtacadoService} from './frota.service';
@Module({imports:[PrismaModule],controllers:[ComercialController,PedidosController,OperacaoAtacadoController,FrotaAtacadoController],providers:[ComercialService,PedidosService,ReservasExpiracaoService,OperacaoAtacadoService,FrotaAtacadoService],exports:[ComercialService]})
export class ComercialModule {}
