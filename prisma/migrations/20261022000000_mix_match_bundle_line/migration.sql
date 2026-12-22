-- AlterTable
ALTER TABLE `mixmatchsettings` ADD COLUMN `displayAsBundleLine` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `bundleImageUrl` TEXT NULL,
    ADD COLUMN `parentProductId` VARCHAR(191) NULL,
    ADD COLUMN `parentVariantId` VARCHAR(191) NULL;
