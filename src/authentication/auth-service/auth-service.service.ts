import { Injectable } from '@nestjs/common';
import { timingSafeEqual, createHmac } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Response } from 'express';
import { UnauthorizedException } from '@nestjs/common';
import { UserServiceService } from '../../user-service/user-service.service';
import { User } from '../../user-schema/user.schema';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DataAuth } from '../../authData-schema/dataAuth.schema';
import { deleteSelectionDTO } from '../../authentication/auth-controller/auth-controller.controller';
import { AuthCreateDto } from '../../authDto/authCreate.dto';

@Injectable()
export class AuthServiceService {
  [x: string]: any;
  constructor(
    private readonly jwtService: JwtService,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(DataAuth.name) private readonly dataAuthModel: Model<DataAuth>,
    private configService: ConfigService,
    private readonly userService: UserServiceService,
  ) { }

  // Mapuje AuthCreateDto na pola schematu DataAuth (encryptionKey generuje hook pre-save)
  async createAuth(dto: AuthCreateDto): Promise<DataAuth> {
    const authDocument = new this.dataAuthModel({
      knownIpHashes: dto.knownIpHashes,
      lastLoginIp: dto.lastLoginIp,
      lastLoginDate: dto.lastLoginDate,
      userID: new Types.ObjectId(dto.userID),
      userAuthID: dto.userAuthID,
      Name: dto.Name,
      Surname: dto.Surname,
      email: dto.email,
      userRefID: dto.userRefID,
      encryptionKey: dto.encryptionKey,
    });
    return authDocument.save();
  }

  // userRefID użytkownika ma postać "<id dokumentu DataAuth>@<numer>"
  async findAuthByUserRefID(userRefID: string): Promise<DataAuth | null> {
    const authDocumentID = userRefID?.split('@')[0];//split to metoda dzieląca string na tablicę według znaku '@' i pobiera pierwszy element,aby uzyskać identyfikator dokumentu DataAuth
    if (!authDocumentID || !Types.ObjectId.isValid(authDocumentID)) {
      return null;
    }
    return this.dataAuthModel.findById(authDocumentID).exec();
  }

  async findAuthByUserID(userId: string): Promise<DataAuth | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    return this.dataAuthModel.findOne({ userId: new Types.ObjectId(userId) }).exec();
  }

  async findUserByAuthIDAndEmail(
    userAuthID: number,
    email: string,
  ): Promise<DataAuth | User | null> {
    let user = await this.dataAuthModel
      .findOne({
        $or: [{ userAuthID }, { email }],
      })
      .exec();
    return user;
  }

  // E-mail i hasło są zapisane zaszyfrowane, więc użytkownika trzeba szukać po odszyfrowaniu
  private async findUserByDecryptedEmail(email: string): Promise<User | null> {
    const users = await this.userModel.find();
    for (const dbUser of users) {
      try {
        if ((dbUser as any).getDecryptedEmail() === email) {
          return dbUser;
        }
      } catch (error) {
        continue;
      }
    }
    return null;
  }

  private async findUserByDecryptedPassword(password: string): Promise<User | null> {
    const users = await this.userModel.find();
    for (const dbUser of users) {
      try {
        if ((dbUser as any).getDecryptedPassword() === password) {
          return dbUser;
        }
      } catch (error) {
        continue;
      }
    }
    return null;
  }

  // Sprawdza e-mail i hasło przed wystawieniem tokenu przez generateJwtToken
  async validateCredentials(email: string, password: string): Promise<User> {
    const userEmail = await this.findUserByDecryptedEmail(email);
    const userPassword = await this.findUserByDecryptedPassword(password);
    let storedPassword = '';
    try {
      storedPassword = userPassword ? (userPassword as any).getDecryptedPassword() : '';
    } catch (error) {
      storedPassword = '';
    }
    const provided = Buffer.from(String(password ?? ''));//Buffer.from służy do tworzenia bufora z podanego ciągu znaków, co jest potrzebne do bezpiecznego porównania hasła
    const stored = Buffer.from(storedPassword);//Bufor służy do bezpiecznego porównania hasła z podanym przez użytkownika,robi to w sposób odporny na ataki timingowe
    const matches =
      stored.length > 0 &&
      provided.length === stored.length &&
      timingSafeEqual(provided, stored);//timingSafeEqual ensures that the comparison is done in constant time to prevent timing attacks
    if (!userEmail || !matches) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return userEmail;
  }

  async getIPAddressesTK(req: any): Promise<string[]> {
    const realIp = req.ip || '127.0.0.1';
    const claimedIp = [
      ...String(req.headers['x-forwarded-for'] ?? '').split(','),
      String(req.headers['cf-connecting-ip'] ?? ''),
    ];
    return claimedIp
      .map(ip => ip.trim().slice(0, 45))
      .filter(ip => ip && ip !== realIp);
  }

  //Modifikowanie struktury przyznawania tokenu JWT dla użytkownika
  async generateJwtToken(identifier: string, res: Response, req: any): Promise<void> {
    const ClaimedIP = await this.getIPAddressesTK(req);
    // Fallback: ClaimedIP[0] -> req.ip -> req.socket?.remoteAddress -> 127.0.0.1
    let ipIdentifier = ClaimedIP[0] || req.ip || req.socket?.remoteAddress || '127.0.0.1';

    // Wyczyść IPv6 wrapper jeśli to ::ffff:xxx.xxx.xxx.xxx
    if (typeof ipIdentifier === 'string' && ipIdentifier.startsWith('::ffff:')) {
      ipIdentifier = ipIdentifier.substring(7);
    }

    const user = await this.findUserByDecryptedEmail(identifier);
    if (!user) {
      throw new UnauthorizedException('The specified user does not exist');
    }

    const ipHash = this.hashIp(ipIdentifier);
    const timestamp = Date.now().toString();
    const ipIdentifierFormatted = `${ipHash}|${timestamp}`;

    const payload: Record<string, any> = {/* tutaj record służy do dynamicznego tworzenia obiektu z właściwościami */
      id: user._id,
      userName: user.userName,
      surname: user.Surname,
      userRefID: user.userRefID,
      ip: ipIdentifierFormatted,
    };

    const token = this.jwtService.sign(payload, {
      secret: this.configService.get('JWT_AUTH_TOKEN'),
      algorithm: 'HS256', // Ten sam algorytm, który wymusza verifyToken
      issuer: 'auth-automation',  // Wystawca tokenu, sprawdzany w verifyToken
      audience: 'auth-automation-client', // Odbiorca tokenu, sprawdzany w verifyToken
      expiresIn: (this.configService.get('JWT_AUTH_TOKEN_EXPIRES_IN') ||
        '1h') as any,
    });

    res.cookie('jwt', token, {
      //jwt oznacza JSON Web Token,który jest standardem otwartym (RFC 7519) definiującym sposób bezpiecznego przekazywania informacji między stronami jako obiekt JSON. W tym przypadku jest używany do uwierzytelniania użytkownika po zalogowaniu.
      httpOnly: true /* Ustawianie cookies jako niedostępnych z poziomu JavaScript,czyli nie można ich odczytać ani zmodyfikować z poziomu klienta */,
      sameSite:
        'strict' /* Wysyłanie cookies z żądaniem do domen o tym samym adresie  */,
      secure:
        process.env.NODE_ENV ===
        'production' /* ustawienie przesyłania tylko przez żądanie HTTPS i ustawienie,aby działa w trybie produkcyjnym na serwerze HTTPS */,
      maxAge: 3600000 /* Długość ważności cookies */,
    }); /* Token JWT został ustawiony w ciasteczku */
  }

  public hashIp(ip: string): string {
    if (!ip || typeof ip !== 'string') {
      throw new Error('Invalid IP address provided to hashIp');
    }
    return createHmac('sha256', this.configService.get<string>('IP_HASH_SECRET') ?? '')
      .update(ip)
      .digest('hex');
  }

  private readonly accurateTimeStamp = new Date().toISOString().replace(
    /\.(\d{3})Z$/,//ta sekwencja ustawia dokładny znacznik czasu z milisekundami
    (_, milliseconds) => `.${milliseconds}000000Z`,
  );

  async getIPAddresses(req: any): Promise<string[]> {
    const realIp = req.ip || '127.0.0.1';
    const claimedIp = [
      ...String(req.headers['x-forwarded-for'] ?? '').split(','),
      String(req.headers['cf-connecting-ip'] ?? ''),
    ];
    return claimedIp
      .map(ip => ip.trim().slice(0, 45))
      .filter(ip => ip && ip !== realIp);
  }

  async registerNewIp(userID: Types.ObjectId, dto: AuthCreateDto, req: any): Promise<{ newIp: boolean, ipIdentifier: string }> {
    await this.createAuth(dto);
    const auth = await this.dataAuthModel.findOne({ userID });

    if (!auth) {
      throw new UnauthorizedException('Authentication failed');
    }

    const claimedIp = await this.getIPAddresses(req);
    const clientIP = claimedIp[0] || req.ip || '127.0.0.1';

    if (!clientIP) {
      throw new UnauthorizedException('Could not determine client IP address');
    }

    const ipHash = this.hashIp(clientIP);
    const ipIdentifier = `${ipHash}|${this.accurateTimeStamp}`;

    const knownIpHashes = auth.knownIpHashes ?? [];
    const newIp = !knownIpHashes.includes(ipIdentifier) &&
      !knownIpHashes.some(hash => hash.split('|')[0] === ipHash);

    const result = await this.dataAuthModel.updateOne(
      { userID },
      {
        $addToSet: { knownIpHashes: ipIdentifier },
        $set: { lastLoginIp: clientIP, lastLoginDate: new Date() },
      }
    );
    if (result.matchedCount !== 1) {
      throw new UnauthorizedException('Authentication data not found');
    }

    return { newIp, ipIdentifier };
  }

  async updateLoginIp(userRefID: string, req: any): Promise<{ newIp: boolean, ipIdentifier: string }> {
    const auth = await this.findAuthByUserRefID(userRefID);
    if (!auth) {
      throw new UnauthorizedException('Authentication data not found');
    }

    const claimedIp = await this.getIPAddresses(req);
    const clientIP = claimedIp[0] || req.ip || '127.0.0.1';

    if (!clientIP) {
      throw new UnauthorizedException('Could not determine client IP address');
    }

    const ipHash = this.hashIp(clientIP);
    const ipIdentifier = `${ipHash}|${this.accurateTimeStamp}`;

    const knownIpHashes = auth.knownIpHashes ?? [];
    const newIp = !knownIpHashes.includes(ipIdentifier) &&
      !knownIpHashes.some(hash => hash.split('|')[0] === ipHash);

    const result = await this.dataAuthModel.updateOne(
      { _id: auth._id },
      {
        $addToSet: { knownIpHashes: ipIdentifier },
        $set: { lastLoginIp: clientIP, lastLoginDate: new Date() },
      }
    );

    if (result.matchedCount !== 1) {
      throw new UnauthorizedException('Failed to update login IP');
    }

    return { newIp, ipIdentifier };
  }

  // Weryfikacja tokenu JWT z dodatkowymi zabezpieczeniami
  async verifyToken(token: string): Promise<any> {
    try {
      const decoded = this.jwtService.verify(token, {
        // Sekret, którym token został podpisany
        secret: this.configService.get<string>('JWT_AUTH_TOKEN'),
        // Akceptujemy tylko HS256 (blokuje atak z algorytmem "none"),czyli algorytm symetryczny, który wymaga tego samego sekretu do podpisania i weryfikacji tokenu
        algorithms: ['HS256'],
        // Token musi pochodzić od naszej aplikacji
        issuer: 'auth-automation',
        // Token musi być przeznaczony dla naszego klienta
        audience: 'auth-automation-client',
        // Tolerancja różnicy zegarów w sekundach przy sprawdzaniu exp,czyli dopuszczalna różnica między czasem serwera a czasem zapisanym w tokenie
        clockTolerance: 8,
      });

      // Sprawdzamy, czy użytkownik z tokenu nadal istnieje w bazie
      const user = await this.userModel.findById(decoded.id);// tutaj sprawdzamy, czy użytkownik z tokenu nadal istnieje w bazie
      if (!user) {//decoded.id to identyfikor użytkownika w bazie danych
        throw new UnauthorizedException('User does not exist');
      }
      return decoded;
    } catch (error) {
      // Każdy błąd zamieniamy na ogólny 401, bez ujawniania szczegółów klientowi
      throw new UnauthorizedException('Invalid token');
    }
  }

  async deleteSelection(deleteDTO: deleteSelectionDTO): Promise<number | Types.ObjectId | undefined> {
    const deletionFilter = {
      userAuthID: deleteDTO.userAuthID,
      userRefID: deleteDTO.userRefID,
    };
    const deletionResult = await this.dataAuthModel.deleteOne(deletionFilter);
    if (deletionResult.deletedCount === 0) {
      throw new UnauthorizedException('Selection deletion failed');
    }
    return <any>({ deletionResult: true });
    //<any> oznacza rzutowanie na dowolny typ, co pozwala na obejście restrykcji typów TypeScript w tym miejscu
  }

  async deleteUser(userId: Types.ObjectId, deleteDTO: deleteSelectionDTO): Promise<any> {
    const firstDeleteProcedure = await this.deleteSelection(deleteDTO);
    if (!firstDeleteProcedure) {
      throw new UnauthorizedException('Initial deletion failed');
    }
    try {
      const user = await this.userModel.findOne({ _id: userId });
      if (!user) {
        throw new UnauthorizedException('User does not exist');
      }
      const deletionResult = await this.userModel.deleteOne({ _id: userId });
      if (deletionResult.deletedCount === 0) {
        throw new UnauthorizedException('User deletion failed');
      }
      return { deletionResult: true };
    } catch (error) {
      throw new UnauthorizedException('Error occurred while deleting the user');
    }
  }

  createIndexes(arg0: string) {
    throw new Error('Function not implemented.');
  }
}
