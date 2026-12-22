-- AlterTable
ALTER TABLE `classicbundlesettings` MODIFY `totalPriceTemplate` VARCHAR(191) NOT NULL DEFAULT 'Total: {original_price} {discounted_price}';

-- CreateTable
CREATE TABLE `ShopifyOrder` (
    `id` VARCHAR(191) NOT NULL,
    `shopDomain` VARCHAR(191) NOT NULL,
    `shopifyOrderId` VARCHAR(191) NOT NULL,
    `orderNumber` VARCHAR(191) NULL,
    `currency` VARCHAR(191) NULL,
    `subtotalPrice` DECIMAL(12, 2) NULL,
    `totalPrice` DECIMAL(12, 2) NULL,
    `totalDiscount` DECIMAL(12, 2) NULL,
    `totalTax` DECIMAL(12, 2) NULL,
    `totalShipping` DECIMAL(12, 2) NULL,
    `refundedAmount` DECIMAL(12, 2) NULL,
    `financialStatus` VARCHAR(191) NULL,
    `fulfillmentStatus` VARCHAR(191) NULL,
    `shopifyCreatedAt` DATETIME(3) NOT NULL,
    `shopifyUpdatedAt` DATETIME(3) NOT NULL,
    `processedAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `isTest` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ShopifyOrder_shopDomain_idx`(`shopDomain`),
    INDEX `ShopifyOrder_shopDomain_shopifyCreatedAt_idx`(`shopDomain`, `shopifyCreatedAt`),
    INDEX `ShopifyOrder_financialStatus_idx`(`financialStatus`),
    INDEX `ShopifyOrder_shopifyCreatedAt_idx`(`shopifyCreatedAt`),
    UNIQUE INDEX `ShopifyOrder_shopDomain_shopifyOrderId_key`(`shopDomain`, `shopifyOrderId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ShopifyOrderLineItem` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `shopifyLineItemId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NULL,
    `variantId` VARCHAR(191) NULL,
    `title` VARCHAR(191) NULL,
    `sku` VARCHAR(191) NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `originalUnitPrice` DECIMAL(12, 2) NULL,
    `discountedUnitPrice` DECIMAL(12, 2) NULL,
    `totalPrice` DECIMAL(12, 2) NULL,
    `discountAmount` DECIMAL(12, 2) NULL,
    `bundleId` VARCHAR(191) NULL,
    `breakId` VARCHAR(191) NULL,
    `bundleQty` INTEGER NULL,
    `isBundleItem` BOOLEAN NOT NULL DEFAULT false,
    `customAttributes` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ShopifyOrderLineItem_shopifyLineItemId_key`(`shopifyLineItemId`),
    INDEX `ShopifyOrderLineItem_orderId_idx`(`orderId`),
    INDEX `ShopifyOrderLineItem_bundleId_idx`(`bundleId`),
    INDEX `ShopifyOrderLineItem_breakId_idx`(`breakId`),
    INDEX `ShopifyOrderLineItem_isBundleItem_idx`(`isBundleItem`),
    INDEX `ShopifyOrderLineItem_bundleId_breakId_idx`(`bundleId`, `breakId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BundleOrder` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `breakId` VARCHAR(191) NULL,
    `bundleQuantity` INTEGER NOT NULL DEFAULT 1,
    `bundleRevenue` DECIMAL(12, 2) NULL,
    `bundleDiscount` DECIMAL(12, 2) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `BundleOrder_orderId_idx`(`orderId`),
    INDEX `BundleOrder_bundleId_idx`(`bundleId`),
    INDEX `BundleOrder_breakId_idx`(`breakId`),
    INDEX `BundleOrder_orderId_bundleId_idx`(`orderId`, `bundleId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ShopifyOrder` ADD CONSTRAINT `ShopifyOrder_shopDomain_fkey` FOREIGN KEY (`shopDomain`) REFERENCES `Shop`(`shopDomain`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShopifyOrderLineItem` ADD CONSTRAINT `ShopifyOrderLineItem_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `ShopifyOrder`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShopifyOrderLineItem` ADD CONSTRAINT `ShopifyOrderLineItem_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `Bundle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BundleOrder` ADD CONSTRAINT `BundleOrder_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `ShopifyOrder`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BundleOrder` ADD CONSTRAINT `BundleOrder_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `Bundle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
