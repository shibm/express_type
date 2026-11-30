import { Router } from 'express';
import { suppliersController } from './suppliers.controller';

export const suppliersRouter = Router();

suppliersRouter.get('/supplierA/hotels', suppliersController.getSupplierAHotels);
suppliersRouter.get('/supplierB/hotels', suppliersController.getSupplierBHotels);
suppliersRouter.post('/suppliers/:supplier/status', suppliersController.setSupplierStatus);
