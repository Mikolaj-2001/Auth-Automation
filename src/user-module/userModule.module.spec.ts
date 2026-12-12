import { Controller, Get, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import { AuthGuard } from '../authentication/auth-guard/auth-guard';
import { AuthServiceService } from '../authentication/auth-service/auth-service.service';
import { UserModule } from './userModule.module';

const verifyToken = jest.fn().mockRejectedValue(new Error('Invalid token'));

@Controller('user')
class TestUserController {
  @Get('last-personal-id')
  lastPersonalID() {
    return { success: true };
  }

  @Get('protected')
  protectedRoute() {
    return { success: true };
  }
}

@Module({
  controllers: [TestUserController],
  providers: [
    { provide: AuthServiceService, useValue: { verifyToken } },
    { provide: AuthGuard, useValue: {} },
  ],
})
class TestUserModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    new UserModule().configure(consumer);
  }
}

describe('UserModule middleware', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [TestUserModule] }).compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.cookies = { jwt: 'invalid-token' };
      next();
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('allows the public PersonalID route even with an invalid token', async () => {
    await request(app.getHttpServer()).get('/user/last-personal-id').expect(200);
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it('continues to reject invalid tokens on other user routes', async () => {
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
    await request(app.getHttpServer()).get('/user/protected').expect(401);
    expect(verifyToken).toHaveBeenCalledWith('invalid-token');
    errorLog.mockRestore();
  });
});
