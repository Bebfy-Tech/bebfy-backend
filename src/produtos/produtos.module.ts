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
  controllers: [CatalogoClienteController, EmbalagensController, ProdutosController, UnidadesController, ComprasController, InventariosController],
  providers: [CatalogoService, EmbalagensService, ProdutosService, UnidadesService, ComprasService, InventariosService],
  exports: [ProdutosService],
})
export class ProdutosModule {}