import { IsNotEmpty, IsNumber } from 'class-validator';
import { Transform } from 'class-transformer';

export class UserLoggingIn {
  @IsNotEmpty()
  userName: string = '';

  @IsNotEmpty()
  @Transform(({ value }) => {
    if (typeof value === 'string') {
      return Number(value);
    }
    return value;
  })
  @IsNumber()
  readonly userAuthID: number = 0;

  @IsNotEmpty()
  email: string = '';
  @IsNotEmpty()
  password: string = '';
}
