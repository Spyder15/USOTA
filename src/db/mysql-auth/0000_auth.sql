CREATE TABLE `user` (
  `id` varchar(128) PRIMARY KEY,
  `name` text NOT NULL,
  `email` varchar(255) NOT NULL UNIQUE,
  `emailVerified` boolean NOT NULL DEFAULT false,
  `twoFactorEnabled` boolean NOT NULL DEFAULT false,
  `image` text,
  `role` varchar(16) NOT NULL DEFAULT 'user',
  `referral_code` varchar(128) NOT NULL UNIQUE,
  `referred_by_id` varchar(128),
  `account_status` varchar(16) NOT NULL DEFAULT 'ACTIVE',
  `kyc_status` varchar(32) NOT NULL DEFAULT 'NOT_SUBMITTED',
  `phone` text,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `user_role_valid` CHECK (`role` IN ('user', 'admin', 'operations')),
  CONSTRAINT `user_account_status_valid` CHECK (`account_status` IN ('ACTIVE', 'SUSPENDED')),
  CONSTRAINT `user_kyc_status_valid` CHECK (`kyc_status` IN ('NOT_SUBMITTED', 'REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED')),
  CONSTRAINT `user_referred_by_fk` FOREIGN KEY (`referred_by_id`) REFERENCES `user` (`id`) ON DELETE SET NULL,
  INDEX `user_created_at_idx` (`createdAt`),
  INDEX `user_referred_by_idx` (`referred_by_id`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `session` (
  `id` varchar(128) PRIMARY KEY,
  `expiresAt` datetime(6) NOT NULL,
  `token` varchar(255) NOT NULL UNIQUE,
  `mfa_verified` boolean NOT NULL DEFAULT false,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `ipAddress` text,
  `userAgent` text,
  `userId` varchar(128) NOT NULL,
  CONSTRAINT `session_user_fk` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE,
  INDEX `session_user_id_idx` (`userId`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `account` (
  `id` varchar(128) PRIMARY KEY,
  `accountId` varchar(128) NOT NULL,
  `providerId` varchar(128) NOT NULL,
  `userId` varchar(128) NOT NULL,
  `accessToken` text, `refreshToken` text, `idToken` text,
  `accessTokenExpiresAt` datetime(6), `refreshTokenExpiresAt` datetime(6),
  `scope` text, `password` text,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `account_user_fk` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE,
  UNIQUE INDEX `account_provider_account_unique` (`providerId`, `accountId`),
  INDEX `account_user_id_idx` (`userId`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `verification` (
  `id` varchar(128) PRIMARY KEY,
  `identifier` varchar(255) NOT NULL,
  `value` text NOT NULL,
  `expiresAt` datetime(6) NOT NULL,
  `createdAt` datetime(6) DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) DEFAULT CURRENT_TIMESTAMP(6),
  INDEX `verification_identifier_idx` (`identifier`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `rateLimit` (
  `id` varchar(128) PRIMARY KEY,
  `key` varchar(255) NOT NULL UNIQUE,
  `count` int NOT NULL,
  `lastRequest` bigint NOT NULL
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE `twoFactor` (
  `id` varchar(128) PRIMARY KEY,
  `secret` text NOT NULL,
  `backupCodes` text NOT NULL,
  `userId` varchar(128) NOT NULL UNIQUE,
  `verified` boolean NOT NULL DEFAULT false,
  `failedVerificationCount` int NOT NULL DEFAULT 0,
  `lockedUntil` datetime(6),
  CONSTRAINT `two_factor_user_fk` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
