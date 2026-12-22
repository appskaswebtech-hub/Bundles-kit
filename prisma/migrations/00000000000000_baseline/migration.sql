-- CreateTable
CREATE TABLE `analyticsevent` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `shopifyOrderId` VARCHAR(191) NOT NULL,
    `orderName` VARCHAR(191) NULL,
    `orderTotal` DOUBLE NOT NULL DEFAULT 0,
    `discountAmount` DOUBLE NOT NULL DEFAULT 0,
    `currency` VARCHAR(191) NOT NULL DEFAULT 'USD',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AnalyticsEvent_shop_createdAt_idx`(`shop` ASC, `createdAt` ASC),
    INDEX `AnalyticsEvent_shop_idx`(`shop` ASC),
    UNIQUE INDEX `AnalyticsEvent_shop_shopifyOrderId_key`(`shop` ASC, `shopifyOrderId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `analyticssetting` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shop` VARCHAR(191) NOT NULL,
    `collectOrderData` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AnalyticsSetting_shop_idx`(`shop` ASC),
    UNIQUE INDEX `AnalyticsSetting_shop_key`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bundle` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `bundleType` VARCHAR(191) NOT NULL DEFAULT 'QUANTITY_BREAKS',
    `prioritySequence` INTEGER NOT NULL DEFAULT 100,
    `status` VARCHAR(191) NOT NULL DEFAULT 'ACTIVE',
    `showWidget` BOOLEAN NOT NULL DEFAULT true,
    `applyOnSubscriptions` BOOLEAN NOT NULL DEFAULT false,
    `numberOfRenewals` VARCHAR(191) NOT NULL DEFAULT 'Unlimited',
    `productSelectionType` VARCHAR(191) NOT NULL DEFAULT 'ALL_PRODUCTS',
    `selectedProductIds` TEXT NULL,
    `shortcode` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Bundle_shop_bundleType_idx`(`shop` ASC, `bundleType` ASC),
    INDEX `Bundle_shop_createdAt_idx`(`shop` ASC, `createdAt` ASC),
    INDEX `Bundle_shop_idx`(`shop` ASC),
    INDEX `Bundle_shop_status_idx`(`shop` ASC, `status` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bundlesubscriptionsettings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `bundle_id` VARCHAR(191) NOT NULL,
    `enable_smart_subscription` BOOLEAN NOT NULL DEFAULT false,
    `subscription_enabled` BOOLEAN NOT NULL DEFAULT false,
    `smart_subscription_installed` BOOLEAN NOT NULL DEFAULT false,
    `subscription_only_product_ids` TEXT NULL,
    `smartsubapikey` TEXT NULL,
    `label` VARCHAR(191) NULL DEFAULT 'Subscribe & Save',
    `status` VARCHAR(191) NULL DEFAULT 'inactive',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `BundleSubscriptionSettings_bundle_id_key`(`bundle_id` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `classicbundleitem` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `variantId` VARCHAR(191) NULL,
    `title` VARCHAR(191) NULL,
    `imageUrl` TEXT NULL,
    `price` DOUBLE NOT NULL DEFAULT 0,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ClassicBundleItem_bundleId_sortOrder_idx`(`bundleId` ASC, `sortOrder` ASC),
    INDEX `ClassicBundleItem_shop_bundleId_idx`(`shop` ASC, `bundleId` ASC),
    INDEX `ClassicBundleItem_shop_idx`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `classicbundlesettings` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `totalPriceTemplate` VARCHAR(191) NOT NULL DEFAULT 'Total: {{original_price}} {{discounted_price}}',
    `ctaButtonText` VARCHAR(191) NOT NULL DEFAULT 'Add to cart',
    `textUnderCta` VARCHAR(191) NOT NULL DEFAULT 'Discounts will be applied at checkout.',
    `discountType` VARCHAR(191) NOT NULL DEFAULT 'PERCENTAGE',
    `discountValue` DOUBLE NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ClassicBundleSettings_bundleId_key`(`bundleId` ASC),
    INDEX `ClassicBundleSettings_shop_idx`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `discountcombination` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `productDiscounts` BOOLEAN NOT NULL DEFAULT true,
    `orderDiscounts` BOOLEAN NOT NULL DEFAULT true,
    `shippingDiscounts` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `DiscountCombination_bundleId_key`(`bundleId` ASC),
    INDEX `DiscountCombination_shop_bundleId_idx`(`shop` ASC, `bundleId` ASC),
    INDEX `DiscountCombination_shop_idx`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `onboarding_steps` (
    `id` VARCHAR(191) NOT NULL,
    `shopId` VARCHAR(191) NOT NULL,
    `stepKey` VARCHAR(191) NOT NULL,
    `isCompleted` BOOLEAN NOT NULL DEFAULT false,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `onboarding_steps_shopId_idx`(`shopId` ASC),
    UNIQUE INDEX `onboarding_steps_shopId_stepKey_key`(`shopId` ASC, `stepKey` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quantitybreak` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL DEFAULT 'FIXED_QUANTITY',
    `quantity` INTEGER NOT NULL,
    `maxQuantity` INTEGER NULL,
    `discountType` VARCHAR(191) NOT NULL DEFAULT 'PERCENTAGE',
    `discountValue` DOUBLE NOT NULL,
    `savingsText` VARCHAR(191) NOT NULL DEFAULT 'Save {{discount_value}}{{discount_unit}}',
    `description` VARCHAR(191) NOT NULL,
    `freeShipping` BOOLEAN NOT NULL DEFAULT false,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `QuantityBreak_bundleId_sortOrder_idx`(`bundleId` ASC, `sortOrder` ASC),
    INDEX `QuantityBreak_shop_bundleId_idx`(`shop` ASC, `bundleId` ASC),
    INDEX `QuantityBreak_shop_idx`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `session` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `state` VARCHAR(191) NOT NULL,
    `isOnline` BOOLEAN NOT NULL DEFAULT false,
    `scope` VARCHAR(191) NULL,
    `expires` DATETIME(3) NULL,
    `accessToken` VARCHAR(191) NOT NULL,
    `userId` BIGINT NULL,
    `firstName` VARCHAR(191) NULL,
    `lastName` VARCHAR(191) NULL,
    `email` VARCHAR(191) NULL,
    `accountOwner` BOOLEAN NOT NULL DEFAULT false,
    `locale` VARCHAR(191) NULL,
    `collaborator` BOOLEAN NULL DEFAULT false,
    `emailVerified` BOOLEAN NULL DEFAULT false,
    `refreshToken` VARCHAR(191) NULL,
    `refreshTokenExpires` DATETIME(3) NULL,

    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shop` (
    `id` VARCHAR(191) NOT NULL,
    `shopDomain` VARCHAR(191) NOT NULL,
    `planName` VARCHAR(191) NOT NULL DEFAULT 'free',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Shop_shopDomain_key`(`shopDomain` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shopplan` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shop` VARCHAR(191) NOT NULL,
    `plan` VARCHAR(191) NOT NULL DEFAULT 'free',
    `subscriptionId` VARCHAR(191) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'active',
    `trialEndsAt` DATETIME(3) NULL,
    `billingStartedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ShopPlan_shop_idx`(`shop` ASC),
    UNIQUE INDEX `ShopPlan_shop_key`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shopsetting` (
    `id` VARCHAR(191) NOT NULL,
    `shopId` VARCHAR(191) NOT NULL,
    `widgetType` VARCHAR(191) NOT NULL DEFAULT 'volume',
    `primary_color` VARCHAR(191) NOT NULL DEFAULT '#1a1a2e',
    `selected_bg` VARCHAR(191) NOT NULL DEFAULT '#f0f4ff',
    `badge_bg` VARCHAR(191) NOT NULL DEFAULT '#1a1a2e',
    `badge_text` VARCHAR(191) NOT NULL DEFAULT '#ffffff',
    `text_color` VARCHAR(191) NOT NULL DEFAULT '#333333',
    `border_color` VARCHAR(191) NOT NULL DEFAULT '#e0e0e0',
    `original_price_color` VARCHAR(191) NOT NULL DEFAULT '#999999',
    `margin_top` INTEGER NOT NULL DEFAULT 16,
    `margin_bottom` INTEGER NOT NULL DEFAULT 16,
    `brandingRemoved` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `ShopSetting_shopId_widgetType_key`(`shopId` ASC, `widgetType` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `standalonebundleitem` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `variantId` VARCHAR(191) NULL,
    `title` VARCHAR(191) NULL,
    `imageUrl` TEXT NULL,
    `defaultQuantity` INTEGER NOT NULL DEFAULT 1,
    `minQuantity` INTEGER NOT NULL DEFAULT 0,
    `maxQuantity` INTEGER NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `StandaloneBundleItem_bundleId_sortOrder_idx`(`bundleId` ASC, `sortOrder` ASC),
    INDEX `StandaloneBundleItem_shop_bundleId_idx`(`shop` ASC, `bundleId` ASC),
    INDEX `StandaloneBundleItem_shop_idx`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `standalonebundleproduct` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `featuredImageUrl` TEXT NULL,
    `discountType` VARCHAR(191) NOT NULL DEFAULT 'PERCENTAGE',
    `discountValue` DOUBLE NOT NULL DEFAULT 0,
    `shopifyProductId` VARCHAR(191) NULL,
    `shopifyVariantId` VARCHAR(191) NULL,
    `shopifyHandle` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `StandaloneBundleProduct_bundleId_key`(`bundleId` ASC),
    INDEX `StandaloneBundleProduct_shop_idx`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `widgetsettings` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundleId` VARCHAR(191) NOT NULL,
    `colors` VARCHAR(191) NOT NULL DEFAULT '{"primary":"#5C6AC4","secondary":"#47C1BF","accent":"#00848E"}',
    `enableVariantPicker` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `WidgetSettings_bundleId_key`(`bundleId` ASC),
    INDEX `WidgetSettings_shop_bundleId_idx`(`shop` ASC, `bundleId` ASC),
    INDEX `WidgetSettings_shop_idx`(`shop` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `classicbundleitem` ADD CONSTRAINT `ClassicBundleItem_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `classicbundlesettings` ADD CONSTRAINT `ClassicBundleSettings_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discountcombination` ADD CONSTRAINT `DiscountCombination_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quantitybreak` ADD CONSTRAINT `QuantityBreak_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shopsetting` ADD CONSTRAINT `ShopSetting_shopId_fkey` FOREIGN KEY (`shopId`) REFERENCES `shop`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `standalonebundleitem` ADD CONSTRAINT `StandaloneBundleItem_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `standalonebundleproduct` ADD CONSTRAINT `StandaloneBundleProduct_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `widgetsettings` ADD CONSTRAINT `WidgetSettings_bundleId_fkey` FOREIGN KEY (`bundleId`) REFERENCES `bundle`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

