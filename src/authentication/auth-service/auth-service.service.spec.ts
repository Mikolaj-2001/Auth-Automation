import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { AuthServiceService } from './auth-service.service';
import { UserServiceService } from '../../user-service/user-service.service';
import { User } from '../../user-schema/user.schema';
import { DataAuth } from '../../authData-schema/dataAuth.schema';

const VALID_ID = '507f1f77bcf86cd799439011';

const execResolving = (value: unknown) => ({ exec: jest.fn().mockResolvedValue(value) });// helper to mock Mongoose exec() calls

const makeUser = (email: string, password: string, extra: Record<string, unknown> = {}) => ({
  _id: VALID_ID,
  userName: 'Test',
  Surname: 'User',
  userRefID: `${VALID_ID}@1`,
  getDecryptedEmail: jest.fn(() => email),
  getDecryptedPassword: jest.fn(() => password),
  ...extra,
});

describe('AuthServiceService', () => {
  let service: AuthServiceService;
  let saveAuth: jest.Mock;
  let dataAuthModel: jest.Mock & {
    findById: jest.Mock;
    findOne: jest.Mock;
    deleteOne: jest.Mock;
    updateOne: jest.Mock;
  };
  let userModel: Record<string, jest.Mock>;
  let jwtService: { sign: jest.Mock; verify: jest.Mock };
  let configService: { get: jest.Mock };

  beforeEach(async () => {
    saveAuth = jest.fn();
    dataAuthModel = Object.assign(
      jest.fn((data: unknown) => ({ data, save: saveAuth })),
      { findById: jest.fn(), findOne: jest.fn(), deleteOne: jest.fn(), updateOne: jest.fn() },
    );
    userModel = { find: jest.fn(), findById: jest.fn(), findOne: jest.fn(), deleteOne: jest.fn() };
    jwtService = { sign: jest.fn().mockReturnValue('signed-token'), verify: jest.fn() };
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'JWT_AUTH_TOKEN') return 'secret';
        if (key === 'IP_HASH_SECRET') return 'ip-secret';
        return undefined;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthServiceService,
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
        { provide: UserServiceService, useValue: {} },
        { provide: getModelToken(User.name), useValue: userModel },//tutaj podajemy model użytkownika dla testów
        { provide: getModelToken(DataAuth.name), useValue: dataAuthModel },
      ],
    }).compile();

    service = module.get<AuthServiceService>(AuthServiceService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createAuth', () => {
    const dto = {
      userAuthID: 1,
      userID: VALID_ID,
      Name: 'Test',
      Surname: 'User',
      email: 'test@example.com',
      userRefID: `${VALID_ID}@1`,
      knownIpHashes: [],
      lastLoginIp: '127.0.0.1',
      lastLoginDate: new Date(),
      encryptionKey: 'some-key',
    } as any;

    it('maps the DTO to the DataAuth schema and saves it', async () => {
      saveAuth.mockResolvedValue({ id: 1, Name: 'Test' });

      await expect(service.createAuth(dto)).resolves.toEqual({ id: 1, Name: 'Test' });

      expect(dataAuthModel).toHaveBeenCalledWith({
        knownIpHashes: [],
        lastLoginIp: '127.0.0.1',
        lastLoginDate: dto.lastLoginDate,
        userID: new Types.ObjectId(VALID_ID),
        userAuthID: 1,
        Name: 'Test',
        Surname: 'User',
        email: 'test@example.com',
        userRefID: `${VALID_ID}@1`,
        encryptionKey: 'some-key',
      });
      expect(saveAuth).toHaveBeenCalledTimes(1);
    });

    it('propagates save errors', async () => {
      saveAuth.mockRejectedValue(new Error('db down'));
      await expect(service.createAuth(dto)).rejects.toThrow('db down');
    });

    it('rejects an invalid userID', async () => {
      await expect(service.createAuth({ ...dto, userID: 'not-an-id' })).rejects.toThrow();
      expect(saveAuth).not.toHaveBeenCalled();
    });
  });

  describe('findAuthByUserRefID', () => {
    it('looks the document up by the id before "@"', async () => {
      const doc = { id: 'doc' };
      dataAuthModel.findById.mockReturnValue(execResolving(doc));

      await expect(service.findAuthByUserRefID(`${VALID_ID}@5`)).resolves.toBe(doc);
      expect(dataAuthModel.findById).toHaveBeenCalledWith(VALID_ID);
    });

    it.each([[''], ['abc@1'], ['@1']])('returns null for %p', async (ref) => {//[''] oznacza pusty string
      await expect(service.findAuthByUserRefID(ref)).resolves.toBeNull();
      expect(dataAuthModel.findById).not.toHaveBeenCalled();
    });

    it('returns null for undefined input', async () => {
      await expect(service.findAuthByUserRefID(undefined as any)).resolves.toBeNull();
    });
  });

  describe('findAuthByUserID', () => {
    it('queries the userId field', async () => {
      const doc = { id: 'auth' };
      dataAuthModel.findOne.mockReturnValue(execResolving(doc));

      await expect(service.findAuthByUserID(VALID_ID)).resolves.toBe(doc);
      expect(dataAuthModel.findOne).toHaveBeenCalledWith({
        userId: new Types.ObjectId(VALID_ID),
      });
    });

    it('rejects an invalid ID without querying', async () => {
      await expect(service.findAuthByUserID('invalid')).resolves.toBeNull();
      expect(dataAuthModel.findOne).not.toHaveBeenCalled();
    });
  });

  describe('findUserByAuthIDAndEmail', () => {
    it('queries by userAuthID or email', async () => {
      const doc = { id: 'doc' };
      dataAuthModel.findOne.mockReturnValue(execResolving(doc));

      await expect(service.findUserByAuthIDAndEmail(7, 'a@b.com')).resolves.toBe(doc);
      expect(dataAuthModel.findOne).toHaveBeenCalledWith({
        $or: [{ userAuthID: 7 }, { email: 'a@b.com' }],
      });
    });

    it('returns null when nothing matches', async () => {
      dataAuthModel.findOne.mockReturnValue(execResolving(null));
      await expect(service.findUserByAuthIDAndEmail(1, 'x@y.com')).resolves.toBeNull();
    });
  });

  describe('validateCredentials', () => {
    it('returns the user when email and password match', async () => {
      const user = makeUser('a@b.com', 'secret123');
      userModel.find.mockResolvedValue([makeUser('other@b.com', 'x'), user]);

      await expect(service.validateCredentials('a@b.com', 'secret123')).resolves.toBe(user);
    });

    it('throws when the password is wrong', async () => {
      userModel.find.mockResolvedValue([makeUser('a@b.com', 'secret123')]);
      await expect(service.validateCredentials('a@b.com', 'secret124')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws when the password length differs', async () => {
      userModel.find.mockResolvedValue([makeUser('a@b.com', 'secret123')]);
      await expect(service.validateCredentials('a@b.com', 'short')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws when the user does not exist', async () => {
      userModel.find.mockResolvedValue([makeUser('other@b.com', 'x')]);
      await expect(service.validateCredentials('a@b.com', 'x')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws when the stored password cannot be decrypted', async () => {
      const user = makeUser('a@b.com', '', {
        getDecryptedPassword: jest.fn(() => {
          throw new Error('bad key');
        }),
      });
      userModel.find.mockResolvedValue([user]);
      await expect(service.validateCredentials('a@b.com', '')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws for an undefined password even when the stored one is empty', async () => {
      userModel.find.mockResolvedValue([makeUser('a@b.com', '')]);
      await expect(service.validateCredentials('a@b.com', undefined as any)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('skips users whose email cannot be decrypted', async () => {
      const broken = makeUser('x', 'x', {
        getDecryptedEmail: jest.fn(() => {
          throw new Error('bad key');
        }),
      });
      const user = makeUser('a@b.com', 'pw');
      userModel.find.mockResolvedValue([broken, user]);

      await expect(service.validateCredentials('a@b.com', 'pw')).resolves.toBe(user);
    });
  });

  describe('generateJwtToken', () => {
    let res: { cookie: jest.Mock };

    beforeEach(() => {
      res = { cookie: jest.fn() };
    });

    it('signs a token and stores it in an httpOnly cookie', async () => {
      const user = makeUser('a@b.com', 'pw');
      const mockReq = { ip: '203.0.113.10', headers: {} };
      userModel.find.mockResolvedValue([user]);
      jest.spyOn(service, 'getIPAddressesTK' as any).mockResolvedValue(['203.0.113.10']);

      await service.generateJwtToken('a@b.com', res as any, mockReq);

      expect(jwtService.sign).toHaveBeenCalledWith(
        {
          id: user._id,
          userName: user.userName,
          surname: user.Surname,
          userRefID: user.userRefID,
          ip: expect.stringMatching(
            new RegExp(`^${service.hashIp('203.0.113.10')}\\|\\d+$`),
          ),
        },
        expect.objectContaining({
          secret: 'secret',
          algorithm: 'HS256',
          issuer: 'auth-automation',
          audience: 'auth-automation-client',
          expiresIn: '1h',
        }),
      );
      expect(res.cookie).toHaveBeenCalledWith(
        'jwt',
        'signed-token',
        expect.objectContaining({ httpOnly: true, sameSite: 'strict', maxAge: 3600000 }),
      );
    });

    it('uses the configured expiration time', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'JWT_AUTH_TOKEN_EXPIRES_IN' ? '15m' : 'secret',
      );
      const mockReq = { ip: '203.0.113.10', headers: {} };
      userModel.find.mockResolvedValue([makeUser('a@b.com', 'pw')]);
      jest.spyOn(service, 'getIPAddressesTK' as any).mockResolvedValue(['203.0.113.10']);

      await service.generateJwtToken('a@b.com', res as any, mockReq);

      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ expiresIn: '15m' }),
      );
    });

    it('throws and sets no cookie when the user does not exist', async () => {
      const mockReq = { ip: '203.0.113.10', headers: {} };
      userModel.find.mockResolvedValue([]);

      await expect(service.generateJwtToken('nobody@b.com', res as any, mockReq)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(jwtService.sign).not.toHaveBeenCalled();
      expect(res.cookie).not.toHaveBeenCalled();
    });

    it('sets secure cookie in production environment', async () => {
      const original = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      
      const user = makeUser('a@b.com', 'pw');
      const mockReq = { ip: '203.0.113.10', headers: {} };
      userModel.find.mockResolvedValue([user]);
      jest.spyOn(service, 'getIPAddressesTK' as any).mockResolvedValue(['203.0.113.10']);

      await service.generateJwtToken('a@b.com', res as any, mockReq);

      expect(res.cookie).toHaveBeenCalledWith(
        'jwt',
        expect.anything(),
        expect.objectContaining({ secure: true }),
      );

      process.env.NODE_ENV = original;
    });
  });

  describe('hashIp', () => {
    it('returns a hexadecimal hash for an IP address', () => {
      const hash = service.hashIp('203.0.113.10');
      expect(/^[0-9a-f]+$/.test(hash)).toBe(true);
    });

    it('returns consistent hash for the same IP', () => {
      const ip = '203.0.113.10';
      const hash1 = service.hashIp(ip);
      const hash2 = service.hashIp(ip);
      expect(hash1).toBe(hash2);
    });

    it('returns different hashes for different IPs', () => {
      const hash1 = service.hashIp('203.0.113.10');
      const hash2 = service.hashIp('203.0.113.11');
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('registerNewIp', () => {
    it('stores a new IP hash and updates login information', async () => {
      const authId = new Types.ObjectId(VALID_ID);
      const ip = '203.0.113.10';
      const mockReq = { ip: ip, headers: {} };
      const mockDto = { userID: authId } as any;
      
      dataAuthModel.findOne.mockResolvedValue({ knownIpHashes: [] });
      dataAuthModel.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
      jest.spyOn(service, 'getIPAddresses' as any).mockResolvedValue([ip]);

      const result = await service.registerNewIp(authId, mockDto, mockReq);

      expect(result.newIp).toBe(true);
      expect(typeof result.ipIdentifier).toBe('string');
      expect(dataAuthModel.updateOne).toHaveBeenCalledWith(
        { userID: authId },
        expect.objectContaining({
          $addToSet: expect.any(Object),
          $set: expect.objectContaining({
            lastLoginIp: ip,
            lastLoginDate: expect.any(Date),
          }),
        }),
      );
    });

    it('does not mark IP as new when it already exists', async () => {
      const authId = new Types.ObjectId(VALID_ID);
      const ip = '203.0.113.10';
      const mockReq = { ip: ip, headers: {} };
      const mockDto = { userID: authId } as any;
      const ipHash = service.hashIp(ip);
      const knownIpIdentifier = `${ipHash}|2024-01-01T00:00:00.000000Z`;
      
      dataAuthModel.findOne.mockResolvedValue({ knownIpHashes: [knownIpIdentifier] });
      dataAuthModel.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 0 });
      jest.spyOn(service, 'getIPAddresses' as any).mockResolvedValue([ip]);

      const result = await service.registerNewIp(authId, mockDto, mockReq);

      expect(result.newIp).toBe(false);
    });

    it('throws when the auth document is not found', async () => {
      const authId = new Types.ObjectId(VALID_ID);
      const mockReq = { ip: '203.0.113.10', headers: {} };
      const mockDto = { userID: authId } as any;
      
      dataAuthModel.findOne.mockResolvedValue(null);

      await expect(service.registerNewIp(authId, mockDto, mockReq)).rejects.toThrow(
        'Authentication failed',
      );
    });

    it('throws when the update does not match any documents', async () => {
      const authId = new Types.ObjectId(VALID_ID);
      const mockReq = { ip: '203.0.113.10', headers: {} };
      const mockDto = { userID: authId } as any;
      
      dataAuthModel.findOne.mockResolvedValue({ knownIpHashes: [] });
      dataAuthModel.updateOne.mockResolvedValue({ matchedCount: 0 });
      jest.spyOn(service, 'getIPAddresses' as any).mockResolvedValue(['203.0.113.10']);

      await expect(service.registerNewIp(authId, mockDto, mockReq)).rejects.toThrow(
        'Authentication data not found',
      );
    });
  });

  describe('updateLoginIp', () => {
    it('updates login IP and known IPs for existing userRefID', async () => {
      const userRefID = `${VALID_ID}@1`;
      const ip = '203.0.113.10';
      const mockReq = {
        ip: ip,
        headers: { 'x-forwarded-for': '', 'cf-connecting-ip': '' },
      };
      dataAuthModel.findById.mockReturnValue(execResolving({ _id: VALID_ID, knownIpHashes: [] }));
      dataAuthModel.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
      
      jest.spyOn(service, 'getIPAddresses' as any).mockResolvedValue([ip]);

      const result = await service.updateLoginIp(userRefID, mockReq);

      expect(result.newIp).toBe(true);
      expect(typeof result.ipIdentifier).toBe('string');
      expect(dataAuthModel.updateOne).toHaveBeenCalledWith(
        { _id: VALID_ID },
        expect.objectContaining({
          $addToSet: expect.any(Object),
          $set: expect.objectContaining({
            lastLoginIp: ip,
            lastLoginDate: expect.any(Date),
          }),
        }),
      );
    });

    it('throws when auth data not found', async () => {
      const userRefID = `${VALID_ID}@1`;
      dataAuthModel.findById.mockReturnValue(execResolving(null));

      await expect(service.updateLoginIp(userRefID, { ip: '203.0.113.10', headers: {} })).rejects.toThrow(
        'Authentication data not found',
      );
    });

    it('throws when update fails', async () => {
      const userRefID = `${VALID_ID}@1`;
      const mockReq = { ip: '203.0.113.10', headers: {} };
      dataAuthModel.findById.mockReturnValue(execResolving({ _id: VALID_ID, knownIpHashes: [] }));
      dataAuthModel.updateOne.mockResolvedValue({ matchedCount: 0 });
      
      jest.spyOn(service, 'getIPAddresses' as any).mockResolvedValue(['203.0.113.10']);

      await expect(service.updateLoginIp(userRefID, mockReq)).rejects.toThrow(
        'Failed to update login IP',
      );
    });
  });

  describe('verifyToken', () => {
    it('returns the decoded payload for a valid token of an existing user', async () => {
      const decoded = { id: VALID_ID };
      jwtService.verify.mockReturnValue(decoded);
      userModel.findById.mockResolvedValue({ _id: VALID_ID });

      await expect(service.verifyToken('token')).resolves.toBe(decoded);
      expect(jwtService.verify).toHaveBeenCalledWith('token', {
        secret: 'secret',
        algorithms: ['HS256'],
        issuer: 'auth-automation',
        audience: 'auth-automation-client',
        clockTolerance: 8,
      });
      expect(userModel.findById).toHaveBeenCalledWith(VALID_ID);
    });

    it('throws a generic 401 when verification fails', async () => {
      jwtService.verify.mockImplementation(() => {
        throw new Error('jwt expired');
      });

      const result = service.verifyToken('token');
      await expect(result).rejects.toThrow(UnauthorizedException);
      await expect(result).rejects.toThrow('Invalid token');
    });

    it('throws a generic 401 when the user no longer exists', async () => {
      jwtService.verify.mockReturnValue({ id: VALID_ID });
      userModel.findById.mockResolvedValue(null);

      await expect(service.verifyToken('token')).rejects.toThrow('Invalid token');
    });

    it('throws for invalid signature', async () => {
      jwtService.verify.mockImplementation(() => {
        throw new Error('invalid signature');
      });

      await expect(service.verifyToken('bad-token')).rejects.toThrow('Invalid token');
    });
  });

  describe('deleteSelection', () => {
    const dto = { userAuthID: 1, userRefID: `${VALID_ID}@1`, userId: new Types.ObjectId(VALID_ID) };

    it('deletes by userAuthID and userRefID', async () => {
      dataAuthModel.deleteOne.mockResolvedValue({ deletedCount: 1 });

      await expect(service.deleteSelection(dto)).resolves.toEqual({ deletionResult: true });
      expect(dataAuthModel.deleteOne).toHaveBeenCalledWith({
        userAuthID: 1,
        userRefID: dto.userRefID,
      });
    });

    it('throws when nothing was deleted', async () => {
      dataAuthModel.deleteOne.mockResolvedValue({ deletedCount: 0 });

      await expect(service.deleteSelection(dto)).rejects.toThrow('Selection deletion failed');
    });
  });

  describe('deleteUser', () => {
    const userId = new Types.ObjectId(VALID_ID);
    const dto = { userAuthID: 1, userRefID: `${VALID_ID}@1`, userId };

    it('deletes the user by ID after deleting the selection', async () => {
      dataAuthModel.deleteOne.mockResolvedValue({ deletedCount: 1 });
      userModel.findOne.mockResolvedValue({ _id: userId });
      userModel.deleteOne.mockResolvedValue({ deletedCount: 1 });

      await expect(service.deleteUser(userId, dto)).resolves.toEqual({ deletionResult: true });
      expect(dataAuthModel.deleteOne).toHaveBeenCalledWith({
        userAuthID: dto.userAuthID,
        userRefID: dto.userRefID,
      });
      expect(userModel.findOne).toHaveBeenCalledWith({ _id: userId });
      expect(userModel.deleteOne).toHaveBeenCalledWith({ _id: userId });
    });

    it('propagates the failure when the selection could not be deleted', async () => {
      dataAuthModel.deleteOne.mockResolvedValue({ deletedCount: 0 });

      await expect(service.deleteUser(userId, dto)).rejects.toThrow(
        'Selection deletion failed',
      );
    });
  });
});
