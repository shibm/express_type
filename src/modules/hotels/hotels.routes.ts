import { Router } from 'express';
import { hotelsController } from './hotels.controller';

export const hotelsRouter = Router();

hotelsRouter.get('/api/hotels', hotelsController.getHotels);
