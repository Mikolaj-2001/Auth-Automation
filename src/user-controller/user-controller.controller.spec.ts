import { Test, TestingModule } from '@nestjs/testing';
import { UserControllerController } from './user-controller.controller';
import { UserServiceService } from '../user-service/user-service.service';
import { AuthServiceService } from '../authentication/auth-service/auth-service.service';
import { PersonalIDService } from '../userDto/userRegistered.dto';
import { Response, Request } from 'express';
import { Types } from 'mongoose';
import { LeakServiceGuard } from '../authLeakDetection/leak-service.guard';
import { AuthConfigMiddleware } from '../auth-config-middelware/auth-config';
import { AuthGuard } from '../authentication/auth-guard/auth-guard';

describe('UserControllerController', () => {
  let controller: UserControllerController;
  let userService: {
    createUser: jest.Mock;
    personalIDInfo: jest.Mock;
    schemaPersonalID: jest.Mock;
  };
  let authService: {
    validateCredentials: jest.Mock;
    findUserByAuthIDAndEmail: jest.Mock;
    registerNewIp: jest.Mock;
    updateLoginIp: jest.Mock;
    generateJwtToken: jest.Mock;
    findAuthByUserRefID: jest.Mock;
    deleteUser: jest.Mock;
  };
  let personalIDService: {
    registerPersonalID: jest.Mock;
    getUserPersonalID: jest.Mock;
  };

  beforeEach(async () => {
    userService = {
      createUser: jest.fn(),
      personalIDInfo: jest.fn(),
      schemaPersonalID: jest.fn(),
    };
    authService = {
      validateCredentials: jest.fn(),
      findUserByAuthIDAndEmail: jest.fn(),
      registerNewIp: jest.fn(),
      updateLoginIp: jest.fn(),
      generateJwtToken: jest.fn(),
      findAuthByUserRefID: jest.fn(),
      deleteUser: jest.fn(),
    };
    personalIDService = {
      registerPersonalID: jest.fn(),
      getUserPersonalID: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserControllerController],
      providers: [
        { provide: UserServiceService, useValue: userService },
        { provide: AuthServiceService, useValue: authService },
        { provide: PersonalIDService, useValue: personalIDService },
      ],
    })
      .overrideGuard(LeakServiceGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthConfigMiddleware)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthGuard)//override AuthGuard to always allow access
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<UserControllerController>(UserControllerController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('newRegistering', () => {
    let res: any;
    let req: any;

    beforeEach(() => {
      res = {
        status: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
        redirect: jest.fn().mockReturnThis(),
      };
      req = {
        ip: '127.0.0.1',
      };
    });

    it('should reject when passwords do not match', async () => {
      const body = {
        userName: 'test',
        Surname: 'user',
        email: 'test@example.com',
        password: 'pass123',
        confirmPassword: 'pass124',
        PersonalID: 12345,
      };

      await controller.newRegistering(body, req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.render).toHaveBeenCalledWith(
        'PageView/userRegisteringForm',
        expect.objectContaining({
          error: 'Passwords do not match.',
        }),
      );
      expect(userService.createUser).not.toHaveBeenCalled();
    });

    it('should reject when PersonalID is not a number', async () => {
      const body = {
        userName: 'test',
        Surname: 'user',
        email: 'test@example.com',
        password: 'pass123',
        confirmPassword: 'pass123',
        PersonalID: 'not-a-number' as unknown as number,
      };

      await controller.newRegistering(body, req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.render).toHaveBeenCalledWith(
        'PageView/userRegisteringForm',
        expect.objectContaining({
          error: 'Personal ID must be a valid number.',
        }),
      );
      expect(userService.createUser).not.toHaveBeenCalled();
    });

    it.each([1234567890, 123456789012])('rejects a PersonalID with the wrong number of digits: %s', async (PersonalID) => {
      await controller.newRegistering({
        userName: 'test',
        Surname: 'user',
        email: 'test@example.com',
        password: 'pass123',
        confirmPassword: 'pass123',
        PersonalID,
      }, req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(userService.createUser).not.toHaveBeenCalled();
    });

    it('should successfully register a user', async () => {
      const body = {
        userName: 'testUser',
        Surname: 'testSurname',
        email: 'test@example.com',
        password: 'pass123',
        confirmPassword: 'pass123',
        PersonalID: 12345678901,
      };

      const userAuthID = 1234567890123456;
      userService.createUser.mockResolvedValue({ userAuthID });

      await controller.newRegistering(body, req, res);

      expect(personalIDService.registerPersonalID).toHaveBeenCalledWith(12345678901);
      expect(userService.createUser).toHaveBeenCalledWith(
        {
          userName: 'testUser',
          Surname: 'testSurname',
          email: 'test@example.com',
          password: 'pass123',
          PersonalID: 12345678901,
        },
        expect.objectContaining({
          Name: 'testUser',
          Surname: 'testSurname',
          email: 'test@example.com',
          userId: expect.any(Types.ObjectId),
        }),
      );
      expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store');
      expect(res.render).toHaveBeenCalledWith('PageView/authIDView', {
        registrationAuthID: userAuthID,
      });
      expect(res.redirect).not.toHaveBeenCalled();
    });

    it('waits for registration to finish before showing the auth ID', async () => {
      const body = {
        userName: 'testUser',
        Surname: 'testSurname',
        email: 'test@example.com',
        password: 'pass123',
        confirmPassword: 'pass123',
        PersonalID: 12345678901,
      };
      let finishRegistration!: (result: { userAuthID: number }) => void;
      userService.createUser.mockReturnValue(new Promise(resolve => {
        finishRegistration = resolve;
      }));

      const registration = controller.newRegistering(body, req, res);
      expect(res.render).not.toHaveBeenCalled();

      finishRegistration({ userAuthID: 1234567890123456 });
      await registration;
      expect(res.render).toHaveBeenCalledWith(
        'PageView/authIDView',
        expect.objectContaining({ registrationAuthID: 1234567890123456 }),
      );
    });

    it('should handle registration errors', async () => {
      const body = {
        userName: 'testUser',
        Surname: 'testSurname',
        email: 'test@example.com',
        password: 'pass123',
        confirmPassword: 'pass123',
        PersonalID: 12345678901,
      };

      userService.createUser.mockRejectedValue(new Error('DB error'));

      await controller.newRegistering(body, req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.render).toHaveBeenCalledWith(
        'PageView/userRegisteringForm',
        expect.objectContaining({
          error: 'DB error',
        }),
      );
    });
  });

  describe('getLastPersonalID', () => {
    it('returns success with lastPersonalID', async () => {
      userService.schemaPersonalID.mockResolvedValue({
        getDecryptedPersonalID: jest.fn().mockReturnValue(12345),
        password: 'encrypted',
        encryptionKey: 'key',
      });

      const result = await controller.getLastPersonalID();

      expect(result).toEqual({
        success: true,
        lastPersonalID: 12345,
        message: 'Personal ID retrieved successfully',
      });
    });

    it('returns failure when no PersonalID found', async () => {
      userService.schemaPersonalID.mockResolvedValue(null);

      const result = await controller.getLastPersonalID();

      expect(result).toEqual({
        success: false,
        lastPersonalID: null,
        message: 'No Personal ID found',
      });
    });

    it('propagates decryption failures', async () => {
      userService.schemaPersonalID.mockResolvedValue({
        getDecryptedPersonalID: jest.fn(() => { throw new Error('Decryption failed'); }),
      });

      await expect(controller.getLastPersonalID()).rejects.toThrow('Decryption failed');
    });
  });

  describe('showRegistrationForm', () => {
    it('returns empty user form', async () => {
      const result = await controller.showRegistrationForm();

      expect(result).toEqual({
        user: {
          userName: '',
          Surname: '',
          email: '',
          PersonalID: '',
        },
      });
    });
  });

  describe('showLoginForm', () => {
    it('returns empty email form', async () => {
      const result = await controller.showLoginForm();

      expect(result).toEqual({
        user: {
          email: '',
        },
      });
    });
  });

  describe('loginUser', () => {
    let res: any;
    let req: any;

    beforeEach(() => {
      res = {
        status: jest.fn().mockReturnThis(),
        render: jest.fn().mockReturnThis(),
      };
      req = {
        ip: '127.0.0.1',
        socket: {
          remoteAddress: '127.0.0.1',
        },
      };
    });

    it('should successfully log in a user', async () => {
      const loginData = {
        userName: 'testUser',
        email: 'test@example.com',
        password: 'pass123',
        userAuthID: 1234567890123456,
      };

      const user = {
        _id: new Types.ObjectId(),
        userRefID: 'auth1@1',
        toObject: jest.fn().mockReturnValue({ userName: 'testUser' }),
      };
      const authData = {
        _id: 'auth1',
        userAuthID: 1234567890123456,
        lastLoginIp: '192.168.1.1',
        knownIpHashes: ['hash1|timestamp1'],
        toObject: jest.fn().mockReturnValue({ 
          userAuthID: 1234567890123456,
          lastLoginIp: '192.168.1.1',
          knownIpHashes: ['hash1|timestamp1'],
        }),
      };

      authService.validateCredentials.mockResolvedValue(user);
      authService.findUserByAuthIDAndEmail.mockResolvedValue(authData);
      authService.generateJwtToken.mockResolvedValue(undefined);
      authService.updateLoginIp.mockResolvedValue({ newIp: true, ipIdentifier: 'hash|timestamp' });

      await controller.loginUser(loginData, req as any, res);

      expect(authService.validateCredentials).toHaveBeenCalledWith('test@example.com', 'pass123');
      expect(authService.generateJwtToken).toHaveBeenCalled();
      expect(authService.updateLoginIp).toHaveBeenCalledWith(user.userRefID, req);
      expect(res.render).toHaveBeenCalledWith(
        'PageView/userAuthTemplate',
        expect.objectContaining({
          email: 'test@example.com',
          user: expect.objectContaining({
            userId: user._id,
            userAuthID: 1234567890123456,
          }),
          ipInfo: expect.objectContaining({
            lastLoginIp: '192.168.1.1',
          }),
        }),
      );
    });

    it('should include password in formUser when login fails', async () => {
      const loginData = {
        userName: 'testUser',
        email: 'test@example.com',
        password: 'pass123',
        userAuthID: 1234567890123456,
      };

      authService.validateCredentials.mockResolvedValue({
        userRefID: 'auth1@1',
        toObject: jest.fn().mockReturnValue({ userName: 'testUser' }),
      });
      authService.findUserByAuthIDAndEmail.mockResolvedValue(null); // No auth data

      await controller.loginUser(loginData, req as any, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.render).toHaveBeenCalledWith(
        'PageView/userLogIn',
        expect.objectContaining({
          user: expect.objectContaining({
            email: 'test@example.com',
            password: 'pass123',
            userAuthID: 1234567890123456,
          }),
        }),
      );
    });

    it('should convert userAuthID from string to number during login', async () => {
      const loginData = {
        userName: 'testUser',
        email: 'test@example.com',
        password: 'pass123',
        userAuthID: '1234567890123456' as unknown as number, // Runtime string
      };

      const user = {
        userRefID: 'auth1@1',
        toObject: jest.fn().mockReturnValue({ userName: 'testUser' }),
      };
      const authData = {
        _id: 'auth1',
        userAuthID: 1234567890123456,
        toObject: jest.fn().mockReturnValue({ userAuthID: 1234567890123456 }),
      };

      authService.validateCredentials.mockResolvedValue(user);
      authService.findUserByAuthIDAndEmail.mockResolvedValue(authData);
      authService.generateJwtToken.mockResolvedValue(undefined);

      await controller.loginUser(loginData, req as any, res);

      // Verify that the string was converted to number
      expect(authService.findUserByAuthIDAndEmail).toHaveBeenCalledWith(
        1234567890123456, // Should be number, not string
        'test@example.com',
      );
    });

    it('should reject when credentials are invalid', async () => {
      const loginData = {
        userName: 'testUser',
        email: 'test@example.com',
        password: 'wrongpass',
        userAuthID: 123,
      };

      authService.validateCredentials.mockRejectedValue(new Error('Invalid credentials'));

      await controller.loginUser(loginData, req as any, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.render).toHaveBeenCalledWith(
        'PageView/userLogIn',
        expect.objectContaining({
          error: 'Invalid credentials',
        }),
      );
    });

    it('should reject when auth data does not belong to user', async () => {
      const loginData = {
        userName: 'testUser',
        email: 'test@example.com',
        password: 'pass123',
        userAuthID: 123,
      };

      const user = {
        userRefID: 'different-auth@1',
      };
      const authData = {
        _id: 'auth1',
      };

      authService.validateCredentials.mockResolvedValue(user);
      authService.findUserByAuthIDAndEmail.mockResolvedValue(authData);

      await controller.loginUser(loginData, req as any, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.render).toHaveBeenCalledWith(
        'PageView/userLogIn',
        expect.objectContaining({
          error: expect.stringContaining('Invalid email, auth ID or password'),
        }),
      );
    });
  });

  describe('logout', () => {
    it('should clear JWT cookie and return success message', async () => {
      const res = {
        clearCookie: jest.fn().mockReturnThis(),
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
      };

      await controller.logout(res as any);

      expect(res.clearCookie).toHaveBeenCalledWith(
        'jwt',
        expect.objectContaining({
          httpOnly: true,
          sameSite: 'strict',
          path: '/',
        }),
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'Logged out successfully' });
    });
  });

  describe('getAuthID', () => {
    it('should return auth data for authenticated user', async () => {
      const authData = {
        userAuthID: 1234567890123456,
        email: 'encrypted_email',
        Name: 'encrypted_name',
        Surname: 'encrypted_surname',
        lastLoginIp: '192.168.1.100',
        lastLoginDate: new Date('2026-12-02T00:00:00Z'),
        getDecryptedEmail: jest.fn().mockReturnValue('test@example.com'),
        getDecryptedName: jest.fn().mockReturnValue('Nicolas'),
        getDecryptedSurname: jest.fn().mockReturnValue('Verith'),
      };

      const authenticatedReq = {
        user: {
          id: 'user123',
          userRefID: 'auth1@1',
        },
      };

      const res = {
        json: jest.fn().mockReturnThis(),
      };

      authService.findAuthByUserRefID.mockResolvedValue(authData);

      await controller.getAuthID(authenticatedReq as any, res as any);

      expect(authService.findAuthByUserRefID).toHaveBeenCalledWith('auth1@1');
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        userAuthID: 1234567890123456,
        email: 'test@example.com',
        Name: 'Nicolas',
        Surname: 'Verith',
        lastLoginIp: '192.168.1.100',
        lastLoginDate: authData.lastLoginDate,
      });
    });

    it('should throw UnauthorizedException when user is not authenticated', async () => {
      const unauthenticatedReq = {
        user: null,
      };

      const res = {
        json: jest.fn().mockReturnThis(),
      };

      await expect(
        controller.getAuthID(unauthenticatedReq as any, res as any),
      ).rejects.toThrow('User not authenticated');
      expect(res.json).not.toHaveBeenCalled();
    });

    it('should throw UnauthorizedException when auth data is not found', async () => {
      const authenticatedReq = {
        user: {
          id: 'user123',
          userRefID: 'auth1@1',
        },
      };

      const res = {
        json: jest.fn().mockReturnThis(),
      };

      authService.findAuthByUserRefID.mockResolvedValue(null);

      await expect(
        controller.getAuthID(authenticatedReq as any, res as any),
      ).rejects.toThrow('Auth data not found');
      expect(res.json).not.toHaveBeenCalled();
    });

    it('should handle logout errors', async () => {
      const res = {
        clearCookie: jest.fn().mockImplementation(() => {
          throw new Error('Clear cookie failed');
        }),
      };

      await expect(controller.logout(res as any)).rejects.toThrow('Clear cookie failed');
    });
  });

  describe('deleteUser', () => {
    let res: any;
    let req: any;

    beforeEach(() => {
      res = {
        redirect: jest.fn().mockReturnThis(),
      };
      req = {
        user: {
          id: new Types.ObjectId().toString(),
          userRefID: 'ref@1',
        },
      };
    });

    it('should successfully delete a user', async () => {
      const authData = {
        email: 'test@example.com',
        userAuthID: 123,
        userRefID: 'ref@1',
        userId: new Types.ObjectId(req.user.id),
      };

      authService.findAuthByUserRefID.mockResolvedValue(authData);

      await controller.deleteUser(req.user.id, res, req);

      expect(authService.findAuthByUserRefID).toHaveBeenCalledWith('ref@1');
      expect(authService.deleteUser).toHaveBeenCalledWith(
        authData.userId,
        {
          userAuthID: authData.userAuthID,
          userRefID: authData.userRefID,
          userId: authData.userId,
        },
      );
      expect(res.redirect).toHaveBeenCalledWith(303, '/user/register');
    });

    it('should reject when user ID does not match', async () => {
      req.user.id = new Types.ObjectId().toString();
      const differentId = new Types.ObjectId().toString();

      await expect(
        controller.deleteUser(differentId, res, req),
      ).rejects.toThrow('You are not authorized to delete this user.');
      expect(authService.deleteUser).not.toHaveBeenCalled();
    });

    it('should reject when auth data is not found', async () => {
      authService.findAuthByUserRefID.mockResolvedValue(null);

      await expect(
        controller.deleteUser(req.user.id, res, req),
      ).rejects.toThrow('Auth data of this user was not found.');
    });

    it('rejects auth data belonging to another user', async () => {
      authService.findAuthByUserRefID.mockResolvedValue({
        userId: new Types.ObjectId(),
      });

      await expect(controller.deleteUser(req.user.id, res, req))
        .rejects.toThrow('Auth data of this user was not found.');
      expect(authService.deleteUser).not.toHaveBeenCalled();
    });
  });
});
