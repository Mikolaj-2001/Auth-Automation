import { Test, TestingModule } from '@nestjs/testing';
import { Types } from 'mongoose';
import { UnauthorizedException } from '@nestjs/common';
import { AuthController } from './auth-controller.controller';
import { AuthServiceService } from '../auth-service/auth-service.service';
import { UserServiceService } from '../../user-service/user-service.service';
import { AuthConfigMiddleware } from '../../auth-config-middelware/auth-config';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: {
    createAuth: jest.Mock;
    findAuthByUserRefID: jest.Mock;
    findAuthByUserID: jest.Mock;
    updateAuth: jest.Mock;
    deleteSelection: jest.Mock;
    deleteUser: jest.Mock;
  };
  let userService: {
    findAllUsers: jest.Mock;
    findUserByRefId: jest.Mock;
    generateUserAuthID: jest.Mock;
  };

  beforeEach(async () => {
    authService = {
      createAuth: jest.fn(),
      findAuthByUserRefID: jest.fn(),
      findAuthByUserID: jest.fn(),
      updateAuth: jest.fn(),
      deleteSelection: jest.fn(),
      deleteUser: jest.fn(),
    };
    userService = {
      findAllUsers: jest.fn().mockResolvedValue([]),
      findUserByRefId: jest.fn(),
      generateUserAuthID: jest.fn().mockResolvedValue(42),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthServiceService, useValue: authService },
        { provide: UserServiceService, useValue: userService },
      ],
    })
      .overrideGuard(AuthConfigMiddleware)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getUser', () => {
    it('returns users and an empty form model without creating an auth', async () => {
      const users = [{ userName: 'A' }];
      userService.findAllUsers.mockResolvedValue(users);

      const result = await controller.getUser();

      expect(userService.findAllUsers).toHaveBeenCalledWith(undefined, undefined);
      expect(userService.findUserByRefId).not.toHaveBeenCalled();
      expect(authService.createAuth).not.toHaveBeenCalled();
      expect(result.users).toBe(users);
      expect(result.user).toBeNull();
      expect(result.authorisation).toBeNull();
      expect(result.createAuthModel).toEqual({
        knownIpHashes: [],
        lastLoginIp: '',
        lastLoginDate: expect.any(Date),
        userID: expect.any(String),
        userAuthID: 42,
        Name: '',
        Surname: '',
        email: '',
        userRefID: '',
        encryptionKey: '',
      });
      expect(Types.ObjectId.isValid(result.createAuthModel.userID)).toBe(true);
    });

    it('returns ipInfo when no existing auth is found', async () => {
      userService.findAllUsers.mockResolvedValue([]);
      authService.findAuthByUserRefID.mockResolvedValue(null);

      const result = await controller.getUser();

      expect(result.ipInfo).toEqual({
        lastLoginIp: null,
        lastLoginDate: null,
        knownIpCount: 0,
        ipHistory: [],
      });
    });

    it('returns the user but does not create an auth when email is missing', async () => {
      const user = { userName: 'Jan', Surname: 'Kowalski' };
      userService.findUserByRefId.mockResolvedValue(user);

      const result = await controller.getUser('ref@1');

      expect(userService.findUserByRefId).toHaveBeenCalledWith('ref@1');
      expect(authService.createAuth).not.toHaveBeenCalled();
      expect(result.user).toBe(user);
      expect(result.authorisation).toBeUndefined();
      expect(result.createAuthModel).toMatchObject({
        Name: 'Jan',
        Surname: 'Kowalski',
        userRefID: 'ref@1',
        email: '',
      });
    });

    it('does not create an auth when only email is given (no user lookup)', async () => {
      const result = await controller.getUser(undefined, 'a@b.com');

      expect(userService.findUserByRefId).not.toHaveBeenCalled();
      expect(authService.createAuth).not.toHaveBeenCalled();
      expect(result.user).toBeNull();
      expect(result.authorisation).toBeNull();
      expect(result.createAuthModel.email).toBe('a@b.com');
    });

    it('creates an auth when both the user and email are present', async () => {
      const user = { userName: 'Jan', Surname: 'Kowalski' };
      const created = { id: 'auth-1' };
      userService.findUserByRefId.mockResolvedValue(user);
      authService.createAuth.mockResolvedValue(created);

      const result = await controller.getUser('ref@1', 'a@b.com');

      expect(userService.findAllUsers).toHaveBeenCalledWith('ref@1', 'a@b.com');
      expect(authService.createAuth).toHaveBeenCalledWith(result.createAuthModel);
      expect(result.createAuthModel).toMatchObject({
        userAuthID: 42,
        Name: 'Jan',
        Surname: 'Kowalski',
        email: 'a@b.com',
        userRefID: 'ref@1',
      });
      expect(result.authorisation).toBe(created);
    });

    it('does not create an auth when the user is not found', async () => {
      userService.findUserByRefId.mockResolvedValue(null);

      const result = await controller.getUser('ref@1', 'a@b.com');

      expect(authService.createAuth).not.toHaveBeenCalled();
      expect(result.authorisation).toBeUndefined();
    });

    it('includes existing auth data in createAuthModel when it exists', async () => {
      const existingAuth = {
        _id: 'auth1',
        userId: new Types.ObjectId(),
        knownIpHashes: ['hash1'],
        lastLoginIp: '203.0.113.10',
        lastLoginDate: new Date('2024-01-01'),
        userAuthID: 123,
      };
      authService.findAuthByUserRefID.mockResolvedValue(existingAuth);

      const result = await controller.getUser('ref@1');

      expect(result.createAuthModel.knownIpHashes).toEqual(['hash1']);
      expect(result.createAuthModel.lastLoginIp).toBe('203.0.113.10');
      expect(result.createAuthModel.lastLoginDate).toEqual(existingAuth.lastLoginDate);
      expect(result.createAuthModel.userAuthID).toBe(123);
    });

    it('propagates service errors', async () => {
      userService.findAllUsers.mockRejectedValue(new Error('db down'));
      await expect(controller.getUser()).rejects.toThrow('db down');
    });
  });

  describe('getUserAuthTemplate', () => {
    it('returns auth, user and users data for authorized request', async () => {
      const auth = { 
        _id: 'auth1', 
        knownIpHashes: [], 
        userRefID: 'ref@1', 
        lastLoginIp: null, 
        lastLoginDate: null, 
        userAuthID: 'auth1',
        getDecryptedEmail: () => 'test@example.com',
        getDecryptedName: () => 'DecryptedName',
      };
      const user = { userName: 'A', toObject: () => ({ userName: 'A' }) };
      authService.findAuthByUserRefID.mockResolvedValue(auth);
      userService.findUserByRefId.mockResolvedValue(user);

      const result = await controller.getUserAuthTemplate('ref@1', {});

      expect(result.auth).toBe(auth);
      expect(result.user).toMatchObject({
        userName: 'DecryptedName',
        email: 'test@example.com',
        userAuthID: 'auth1',
        _id: 'auth1',
      });
      expect(result.ipInfo).toMatchObject({
        lastLoginIp: null,
        lastLoginDate: null,
        knownIpCount: 0,
      });
    });

    it('throws when userRefID is not found', async () => {
      authService.findAuthByUserRefID.mockResolvedValue(null);

      await expect(
        controller.getUserAuthTemplate('ref@1', {}),
      ).rejects.toThrow('You are unauthorized to view this auth template.');
    });

    it('returns ipInfo from auth when available', async () => {
      const auth = {
        _id: 'auth1',
        userRefID: 'ref@1',
        lastLoginIp: '203.0.113.10',
        lastLoginDate: new Date('2024-01-01'),
        knownIpHashes: ['hash1', 'hash2'],
      };
      const user = { userName: 'A', toObject: () => ({ userName: 'A' }) };
      authService.findAuthByUserRefID.mockResolvedValue(auth);
      userService.findUserByRefId.mockResolvedValue(user);

      const result = await controller.getUserAuthTemplate('ref@1', {});

      expect(result.ipInfo).toMatchObject({
        lastLoginIp: '203.0.113.10',
        lastLoginDate: auth.lastLoginDate,
        knownIpCount: 2,
      });
    });
  });

  describe('getUserAuthTemplateSingle', () => {
    it('provides the user ID separately from the auth document ID', async () => {
      const userId = new Types.ObjectId();
      const authId = new Types.ObjectId();
      authService.findAuthByUserRefID.mockResolvedValue({ _id: authId, userAuthID: 7 });
      userService.findUserByRefId.mockResolvedValue({
        _id: userId,
        toObject: () => ({ _id: userId, userRefID: 'ref@1' }),
      });

      const result = await controller.getUserAuthTemplateSingle('ref@1');

      expect(result.user.userId).toBe(userId);
      expect(result.user._id).toBe(authId);
    });
  });

  describe('updateAuth', () => {
    const authId = 'ref@1';

    it('throws when the user is not authorized', async () => {
      authService.findAuthByUserRefID.mockResolvedValue(null);

      await expect(
        controller.updateAuth(authId, { name: 'New' } as any, { user: { userRefID: 'ref@1' } }),
      ).rejects.toThrow('You are not authorized to update this auth.');
    });

    it('throws when the ID does not match auth.userRefID', async () => {
      const auth = { _id: 'auth1', userRefID: 'ref@1' };
      authService.findAuthByUserRefID.mockResolvedValue(auth);

      await expect(
        controller.updateAuth('ref@2', { name: 'New' } as any, { user: { userRefID: 'ref@2' } }),
      ).rejects.toThrow('You are not authorized to update this auth.');
    });

    it('throws when trying to change userRefID to a different value', async () => {
      const auth = { _id: 'auth1', userRefID: 'ref@1' };
      authService.findAuthByUserRefID.mockResolvedValue(auth);

      await expect(
        controller.updateAuth('ref@1', { userRefID: 'other@1' }, {
          user: { userRefID: 'ref@1' },
        }),
      ).rejects.toThrow('Invalid userRefID.');
    });

    it('updates auth successfully and returns the updated auth', async () => {
      const auth = { _id: 'auth1', userRefID: 'ref@1' };
      const updated = { ...auth, name: 'New' };
      authService.findAuthByUserRefID.mockResolvedValue(auth);
      authService.updateAuth.mockResolvedValue(updated);

      const result = await controller.updateAuth('ref@1', { name: 'New' } as any, {
        user: { userRefID: 'ref@1', id: 1 },
      });

      expect(result.message).toBe('Update successful.');
      expect(result.updatedAuth).toBe(updated);
      expect(result.user).toEqual({ userRefID: 'ref@1', id: 1 });
      expect(authService.updateAuth).toHaveBeenCalledWith('ref@1', { name: 'New' });
    });

    it('returns failure message when update returns null', async () => {
      const auth = { _id: 'auth1', userRefID: 'ref@1' };
      authService.findAuthByUserRefID.mockResolvedValue(auth);
      authService.updateAuth.mockResolvedValue(null);

      const result = await controller.updateAuth('ref@1', { name: 'New' } as any, {
        user: { userRefID: 'ref@1' },
      });

      expect(result.message).toBe('Update failed.');
    });

    it('propagates service errors after authorization check', async () => {
      const auth = { _id: 'auth1', userRefID: 'ref@1' };
      authService.findAuthByUserRefID.mockResolvedValue(auth);
      authService.updateAuth.mockRejectedValue(new Error('db error'));

      await expect(
        controller.updateAuth('ref@1', { name: 'New' } as any, { user: { userRefID: 'ref@1' } }),
      ).rejects.toThrow('db error');
    });
  });

  describe('deleteAuth', () => {
    const userId = new Types.ObjectId();
    const auth = { _id: new Types.ObjectId(), userRefID: 'auth-ref', userAuthID: 7, userId };
    const req = { user: { id: userId.toString(), userRefID: 'ref@1' } };
    const dto = { userAuthID: 7, userRefID: 'ref@1', userId };

    beforeEach(() => {
      authService.findAuthByUserRefID.mockResolvedValue(auth);
      authService.findAuthByUserID.mockResolvedValue(auth);
    });

    it('rejects a missing auth record', async () => {
      authService.findAuthByUserRefID.mockResolvedValue(null);
      await expect(controller.deleteAuth('ref@1', dto, req))
        .rejects.toThrow('You are not authorized to delete this auth.');
      expect(authService.deleteUser).not.toHaveBeenCalled();
    });

    it('rejects a reference ID from another user', async () => {
      await expect(controller.deleteAuth('other@1', dto, req))
        .rejects.toThrow('You are not authorized to delete this auth.');
      expect(authService.deleteUser).not.toHaveBeenCalled();
    });

    it('rejects different auth records for the two lookups', async () => {
      authService.findAuthByUserID.mockResolvedValue({ ...auth, _id: new Types.ObjectId() });
      await expect(controller.deleteAuth('ref@1', dto, req))
        .rejects.toThrow('You are not authorized to delete this auth.');
      expect(authService.deleteUser).not.toHaveBeenCalled();
    });

    it.each([
      ['userAuthID', { ...dto, userAuthID: 99 }],
      ['userRefID', { ...dto, userRefID: 'other@1' }],
      ['userId', { ...dto, userId: new Types.ObjectId() }],
    ])('rejects a mismatched %s', async (_field, selection) => {
      await expect(controller.deleteAuth('ref@1', selection, req))
        .rejects.toThrow('The selection does not match your auth data.');
      expect(authService.deleteUser).not.toHaveBeenCalled();
    });

    it('deletes the authenticated user and auth record', async () => {
      const deleted = { deletionResult: true };
      authService.deleteUser.mockResolvedValue(deleted);

      const result = await controller.deleteAuth('ref@1', dto, req);

      expect(authService.findAuthByUserID).toHaveBeenCalledWith(req.user.id);
      expect(authService.deleteUser).toHaveBeenCalledWith(userId, {
        userAuthID: auth.userAuthID,
        userRefID: auth.userRefID,
        userId,
      });
      expect(result.userToDelete).toBe(deleted);
    });

    it('propagates deletion errors', async () => {
      authService.deleteUser.mockRejectedValue(new Error('db error'));
      await expect(controller.deleteAuth('ref@1', dto, req)).rejects.toThrow('db error');
    });
  });

  describe('createAuth', () => {
    const dto = {
      knownIpHashes: [],
      lastLoginIp: '',
      lastLoginDate: new Date(),
      userID: new Types.ObjectId().toString(),
      userAuthID: 1,
      Name: 'Test',
      Surname: 'User',
      email: 'test@example.com',
      userRefID: 'ref@1',
      encryptionKey: 'test-key'
    };

    it('creates an auth for an authenticated request', async () => {
      const created = { id: 'auth-1' };
      authService.createAuth.mockResolvedValue(created);

      await expect(controller.createAuth(dto, { user: { id: 1 } })).resolves.toEqual({
        message: 'Creation successful.',
        createdAuth: created,
      });
      expect(authService.createAuth).toHaveBeenCalledWith(dto);
    });

    it('does not create an auth for an unauthenticated request', async () => {
      const result = await controller.createAuth(dto, {});

      expect(authService.createAuth).not.toHaveBeenCalled();
      expect(result.createdAuth).toBeUndefined();
    });

    it('propagates service errors', async () => {
      authService.createAuth.mockRejectedValue(new Error('db down'));
      await expect(controller.createAuth(dto, { user: {} })).rejects.toThrow('db down');
    });
  });
});
