import {ComprasAvancadasController} from './compras/compras-avancadas.controller';
import {ComprasAvancadasService} from './compras/compras-avancadas.service';
import {EstoqueAvancadoController} from './estoque-avancado/estoque-avancado.controller';
import {EstoqueAvancadoService} from './estoque-avancado/estoque-avancado.service';
import { DepositosController } from './depositos/depositos.controller';
import { DepositosService } from './depositos/depositos.service';
import { CatalogoClienteController } from '../catalogo/catalogo.controller';
import { CatalogoService } from '../catalogo/catalogo.service';
import { EmbalagensController } from './embalagens.controller';
import { EmbalagensService } from './embalagens.service';
import { ComprasController } from './compras/compras.controller';
import { ComprasService } from './compras/compras.service';
import { UnidadesController } from './unidades.controller';
import { UnidadesService } from './unidades-medida';
import { InventariosController } from './inventarios/inventarios.controller';
import { InventariosService } from './inventarios/inventarios.service';
import { Module } from '@nestjs/common';
import { ProdutosService } from './produtos.service';
import { ProdutosController } from './produtos.controller';
import { PrismaModule } from '../core/prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [ComprasAvancadasController, EstoqueAvancadoController, DepositosController, CatalogoClienteController, EmbalagensController, ProdutosController, UnidadesController, ComprasController, InventariosController],
  providers: [ComprasAvancadasService, EstoqueAvancadoService, DepositosService, CatalogoService, EmbalagensService, ProdutosService, UnidadesService, ComprasService, InventariosService],
  exports: [ProdutosService],
})
export class ProdutosModule {}