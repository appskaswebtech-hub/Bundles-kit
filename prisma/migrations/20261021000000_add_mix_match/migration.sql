-- CreateTable
CREATE TABLE `mixmatchitem` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `productHandle` VARCHAR(191) NULL,
    `title` VARCHAR(191) NULL,
    `imageUrl` TEXT NULL,
    `variantIds` TEXT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `MixMatchItem_shop_idx`(`shop`),
    INDEX `MixMatchItem_shop_bundleId_idx`(`shop`, `bundleId`),
    INDEX `MixMatchItem_bundleId_sortOrder_idx`(`bundleId`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mixmatchtier` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `discountType` VARCHAR(191) NOT NULL DEFAULT 'PERCENTAGE',
    `discountValue` DOUBLE NOT NULL DEFAULT 0,
    `label` VARCHAR(191) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `MixMatchTier_shop_idx`(`shop`),
    INDEX `MixMatchTier_shop_bundleId_idx`(`shop`, `bundleId`),
    INDEX `MixMatchTier_bundleId_sortOrder_idx`(`bundleId`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mixmatchsettings` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `minItems` INTEGER NOT NULL DEFAULT 2,
    `maxItems` INTEGER NULL,
    `allowDuplicates` BOOLEAN NOT NULL DEFAULT true,
    `discountType` VARCHAR(191) NOT NULL DEFAULT 'PERCENTAGE',
    `discountValue` DOUBLE NOT NULL DEFAULT 0,
    `progressText` VARCHAR(191) NOT NULL DEFAULT 'Add {{remaining}} more item(s) to unlock the bundle',
    `completeText` VARCHAR(191) NOT NULL DEFAULT 'Bundle complete! Discount applied at checkout.',
    `totalPriceTemplate` VARCHAR(191) NOT NULL DEFAULT 'Total: {{original_price}} {{discounted_price}}',
    `ctaButtonText` VARCHAR(191) NOT NULL DEFAULT 'Add bundle to cart',
    `textUnderCta` VARCHAR(191) NOT NULL DEFAULT 'Discounts will be applied at checkout.',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MixMatchSettings_bundleId_key`(`bundleId`),
    INDEX `MixMatchSettings_shop_idx`(`shop`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `mixmatchitem` ADD CONSTRAINT `MixMatchItem_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mixmatchtier` ADD CONSTRAINT `MixMatchTier_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mixmatchsettings` ADD CONSTRAINT `MixMatchSettings_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
